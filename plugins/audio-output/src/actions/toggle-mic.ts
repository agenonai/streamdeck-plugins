import streamDeck, {
	action,
	SingletonAction,
	type KeyAction,
	type KeyDownEvent,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";
import type { MicFrames } from "../mic-frames.js";
import type { MicService, MicStatus } from "../mic-service.js";

/** Stream Deck accepts about 10 image updates per second per key. */
const FRAME_MS = 100;

/** What the key image shows; several statuses can share one. */
type Look = "live" | "muted" | "static";

type VisibleKey = {
	target: KeyAction;
	release: () => void;
	look: Look | null;
	title: string | null;
	/** Changes whenever the running animation is superseded. */
	animation: number;
	timer: ReturnType<typeof setTimeout> | null;
	/** Serializes SDK writes so an older frame can never land after a newer one. */
	writes: Promise<void>;
};

const LOOKS: Record<MicStatus, Look> = {
	live: "live",
	unprotected: "live",
	muted: "muted",
	error: "static",
};

const TITLES: Record<MicStatus, string> = {
	live: "",
	muted: "",
	unprotected: "can't\nmute",
	error: "mic\nerror",
};

@action({ UUID: "ai.agenon.audio-output.mic" })
export class ToggleMicAction extends SingletonAction {
	private readonly keys = new Map<string, VisibleKey>();

	constructor(
		private readonly service: MicService,
		private readonly frames: MicFrames,
	) {
		super();
	}

	/** Re-renders every visible key of this action. Called on microphone state changes. */
	async render(): Promise<void> {
		await Promise.all([...this.keys.values()].map((key) => this.paint(key)));
	}

	override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		this.remove(ev.action.id);
		const key: VisibleKey = {
			target: ev.action as KeyAction,
			release: this.service.keyVisible(),
			look: null,
			title: null,
			animation: 0,
			timer: null,
			writes: Promise.resolve(),
		};
		this.keys.set(ev.action.id, key);
		await this.service.refresh();
		await this.paint(key);
	}

	override async onWillDisappear(ev: WillDisappearEvent): Promise<void> {
		this.remove(ev.action.id);
	}

	override async onKeyDown(ev: KeyDownEvent): Promise<void> {
		const ok = await this.service.toggle();
		await this.render();
		if (!ok) {
			await ev.action.showAlert();
		}
	}

	private remove(id: string): void {
		const key = this.keys.get(id);
		if (key === undefined) {
			return;
		}
		this.stop(key);
		key.release();
		this.keys.delete(id);
	}

	private stop(key: VisibleKey): void {
		key.animation += 1;
		if (key.timer !== null) {
			clearTimeout(key.timer);
			key.timer = null;
		}
	}

	private isVisible(key: VisibleKey): boolean {
		return this.keys.get(key.target.id) === key;
	}

	private write(key: VisibleKey, update: () => Promise<void>): Promise<void> {
		key.writes = key.writes
			.then(async () => {
				if (this.isVisible(key)) {
					await update();
				}
			})
			.catch((err: unknown) => {
				streamDeck.logger.error("failed to update microphone key", err);
			});
		return key.writes;
	}

	private paint(key: VisibleKey): Promise<void> {
		// A key that disappeared while a read was pending must not start timers.
		if (!this.isVisible(key)) {
			return Promise.resolve();
		}
		const { status } = this.service.getState();

		const title = TITLES[status];
		if (key.title !== title) {
			key.title = title;
			void this.write(key, () => key.target.setTitle(title));
		}

		const look = LOOKS[status];
		if (key.look === look) {
			return key.writes;
		}
		const previous = key.look;
		key.look = look;
		this.stop(key);
		return this.animate(key, look, previous);
	}

	private animate(key: VisibleKey, look: Look, previous: Look | null): Promise<void> {
		const { live, toMuted } = this.frames;
		// `once` plays through, then `loop` repeats. An undefined image restores the manifest image.
		let once: (string | undefined)[] = [];
		let loop: readonly string[] = [];

		if (look === "muted") {
			once = previous === null || toMuted.length === 0 ? [toMuted[toMuted.length - 1]] : [...toMuted];
		} else {
			if (previous === "muted" && look === "live") {
				once = [...toMuted].reverse();
			}
			if (look === "live") {
				loop = live;
			}
			if (loop.length === 0) {
				once.push(undefined);
			}
		}

		const animation = key.animation;
		const state = look === "muted" ? 1 : 0;
		let index = 0;
		const step = async (): Promise<void> => {
			const first = index === 0;
			const image = index < once.length ? once[index] : loop[(index - once.length) % loop.length];
			index += 1;
			await this.write(key, async () => {
				if (key.animation !== animation) {
					return;
				}
				await key.target.setImage(image);
				if (first) {
					await key.target.setState(state);
				}
			});
			if (key.animation === animation && (index < once.length || loop.length > 0)) {
				key.timer = setTimeout(() => {
					key.timer = null;
					void step();
				}, FRAME_MS);
			}
		};
		return step();
	}
}
