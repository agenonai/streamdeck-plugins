// Reads and sets the CoreAudio mute flag of every microphone.
// Usage: mic-mute status | mute [--uid <uid>] | unmute [--uid <uid>]
// Prints the state after the operation as one JSON line. Never touches volume.
import CoreAudio
import Foundation

struct Failure: Error {
	let message: String
}

struct Device: Encodable {
	let uid: String
	let name: String
	let isDefault: Bool
	let canMute: Bool
	let muted: Bool
}

struct Entry {
	let id: AudioObjectID
	let info: Device
}

struct Output: Encodable {
	let devices: [Device]
}

let usage = "usage: mic-mute status | mute [--uid <uid>] | unmute [--uid <uid>]"
let system = AudioObjectID(kAudioObjectSystemObject)

func address(
	_ selector: AudioObjectPropertySelector,
	_ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal
) -> AudioObjectPropertyAddress {
	AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: kAudioObjectPropertyElementMain)
}

func readUInt32(_ id: AudioObjectID, _ property: AudioObjectPropertyAddress) throws -> UInt32 {
	var property = property
	var value: UInt32 = 0
	var size = UInt32(MemoryLayout<UInt32>.size)
	let status = AudioObjectGetPropertyData(id, &property, 0, nil, &size, &value)
	guard status == noErr else {
		throw Failure(message: "CoreAudio read failed (\(status))")
	}
	return value
}

func readString(_ id: AudioObjectID, _ selector: AudioObjectPropertySelector) throws -> String {
	var property = address(selector)
	var value: Unmanaged<CFString>?
	var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
	let status = AudioObjectGetPropertyData(id, &property, 0, nil, &size, &value)
	guard status == noErr, let string = value?.takeRetainedValue() else {
		throw Failure(message: "CoreAudio string read failed (\(status))")
	}
	return string as String
}

func deviceIDs() throws -> [AudioObjectID] {
	var property = address(kAudioHardwarePropertyDevices)
	var size: UInt32 = 0
	var status = AudioObjectGetPropertyDataSize(system, &property, 0, nil, &size)
	guard status == noErr else {
		throw Failure(message: "cannot list audio devices (\(status))")
	}
	var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
	status = AudioObjectGetPropertyData(system, &property, 0, nil, &size, &ids)
	guard status == noErr else {
		throw Failure(message: "cannot list audio devices (\(status))")
	}
	return Array(ids.prefix(Int(size) / MemoryLayout<AudioObjectID>.size))
}

func hasInputStreams(_ id: AudioObjectID) -> Bool {
	var property = address(kAudioDevicePropertyStreams, kAudioObjectPropertyScopeInput)
	var size: UInt32 = 0
	return AudioObjectGetPropertyDataSize(id, &property, 0, nil, &size) == noErr && size > 0
}

/** Virtual and aggregate devices are not microphones. */
func isSoftwareDevice(_ id: AudioObjectID) -> Bool {
	guard let transport = try? readUInt32(id, address(kAudioDevicePropertyTransportType)) else {
		return false
	}
	return [
		kAudioDeviceTransportTypeVirtual,
		kAudioDeviceTransportTypeAggregate,
		kAudioDeviceTransportTypeAutoAggregate,
	].contains(transport)
}

func canSetMute(_ id: AudioObjectID) -> Bool {
	var property = address(kAudioDevicePropertyMute, kAudioObjectPropertyScopeInput)
	var settable: DarwinBoolean = false
	return AudioObjectHasProperty(id, &property)
		&& AudioObjectIsPropertySettable(id, &property, &settable) == noErr
		&& settable.boolValue
}

func microphones() throws -> [Entry] {
	let defaultID = try readUInt32(system, address(kAudioHardwarePropertyDefaultInputDevice))
	return try deviceIDs().compactMap { id in
		let isDefault = id == defaultID
		guard hasInputStreams(id), isDefault || !isSoftwareDevice(id) else {
			return nil
		}
		let canMute = canSetMute(id)
		var muted = false
		if canMute {
			muted = try readUInt32(id, address(kAudioDevicePropertyMute, kAudioObjectPropertyScopeInput)) != 0
		}
		return Entry(
			id: id,
			info: Device(
				uid: try readString(id, kAudioDevicePropertyDeviceUID),
				name: try readString(id, kAudioObjectPropertyName),
				isDefault: isDefault,
				canMute: canMute,
				muted: muted
			)
		)
	}
}

/** Attempts every target before reporting the ones that failed. */
func setMute(_ muted: Bool, uid: String?) throws {
	let all = try microphones()
	let targets: [Entry]
	if let uid {
		targets = all.filter { $0.info.uid == uid }
		guard let target = targets.first else {
			throw Failure(message: "no microphone with uid \(uid)")
		}
		guard target.info.canMute else {
			throw Failure(message: "\(target.info.name) cannot be muted")
		}
	} else {
		targets = all.filter { $0.info.canMute }
	}

	var failed: [String] = []
	for target in targets {
		var property = address(kAudioDevicePropertyMute, kAudioObjectPropertyScopeInput)
		var value: UInt32 = muted ? 1 : 0
		let status = AudioObjectSetPropertyData(
			target.id, &property, 0, nil, UInt32(MemoryLayout<UInt32>.size), &value)
		if status != noErr {
			failed.append("\(target.info.name) (\(status))")
		}
	}
	guard failed.isEmpty else {
		throw Failure(message: "failed to set mute on: \(failed.joined(separator: ", "))")
	}
}

func run(_ arguments: [String]) throws {
	switch arguments.first {
	case "status" where arguments.count == 1:
		break
	case "mute", "unmute":
		var uid: String?
		if arguments.count == 3, arguments[1] == "--uid", !arguments[2].isEmpty {
			uid = arguments[2]
		} else if arguments.count != 1 {
			throw Failure(message: usage)
		}
		try setMute(arguments[0] == "mute", uid: uid)
	default:
		throw Failure(message: usage)
	}
	let data = try JSONEncoder().encode(Output(devices: try microphones().map { $0.info }))
	print(String(decoding: data, as: UTF8.self))
}

do {
	try run(Array(CommandLine.arguments.dropFirst()))
} catch {
	let message = (error as? Failure)?.message ?? error.localizedDescription
	FileHandle.standardError.write(Data("mic-mute: \(message)\n".utf8))
	exit(1)
}
