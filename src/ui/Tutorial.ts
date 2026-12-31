// A hands-on walkthrough: each step moves on when the player actually does the thing.
import type { Mode } from '../core/types';

/** What the player has done so far; the tutorial compares against a snapshot per step. */
export interface Progress {
  hands: number;
  notes: number;
  plucks: number;
  hits: number;
  chord: string;
  strings: number;
  camera: boolean;
}

interface Step {
  mode: Mode;
  title: string;
  text: string;
  mouse?: string; // wording when there is no camera
  goal: number;
  done: (now: Progress, start: Progress) => number; // how far towards the goal
  enter?: () => void;
}

const SEEN = 'airband.tutorial';

export class Tutorial {
  private index = -1;
  private start!: Progress;
  private finishedAt = 0;
  private shown = '';
  private readonly steps: Step[];
  private el = document.createElement('div');

  constructor(
    parent: HTMLElement,
    private setMode: (m: Mode) => void,
    private progress: () => Progress,
    actions: { clearStrings: () => void; restring: () => void },
  ) {
    this.restring = actions.restring;
    this.steps = [
      { mode: 'piano', title: 'Show your hands', text: 'Hold both hands up, open, facing the camera. Keep your wrists in view.', mouse: 'No camera: press Next.', goal: 2, done: (n) => n.hands },
      { mode: 'piano', title: 'Play the piano', text: 'Point your index finger at a key (it lights up), then dip it down. Play 3 notes.', mouse: 'Click 3 keys, or press A, S, D.', goal: 3, done: (n, s) => n.notes - s.notes },
      { mode: 'guitar', title: 'Strum the guitar', text: 'Sweep your index finger down across all the strings.', mouse: 'Drag down across the strings.', goal: 6, done: (n, s) => n.plucks - s.plucks },
      { mode: 'guitar', title: 'Pinch a button', text: 'Bring thumb and index together over the C chord at the top, then let go.', mouse: 'Click the C chord at the top.', goal: 1, done: (n) => (n.chord === 'C' ? 1 : 0) },
      { mode: 'guitar', title: 'Stretch a string', text: 'Pinch with both hands, pull them far apart, then let go.', mouse: 'This one needs the camera: press Next.', goal: 1, done: (n, s) => n.strings - s.strings, enter: actions.clearStrings },
      { mode: 'drums', title: 'Hit the drums', text: 'Raise your hand above a pad and swing the whole hand down. Hit 4 times.', mouse: 'Click the pads, or press Z, X, C.', goal: 4, done: (n, s) => n.hits - s.hits },
      { mode: 'all', title: 'The whole band', text: 'Drums on the left, strings on the right, keys below. Play one sound on each.', goal: 3, done: (n, s) => [n.notes > s.notes, n.plucks > s.plucks, n.hits > s.hits].filter(Boolean).length },
    ];
    this.el.id = 'tutorial';
    this.el.hidden = true;
    this.el.setAttribute('role', 'status');
    this.el.innerHTML = `<div class="step"></div><div class="body"><b></b><span></span></div>
      <div class="meter"><i></i></div><button data-air class="next">Next</button><button data-air class="quit">Skip tutorial</button>`;
    parent.append(this.el);
    this.el.querySelector<HTMLButtonElement>('.next')!.onclick = () => this.go(this.index + 1);
    this.el.querySelector<HTMLButtonElement>('.quit')!.onclick = () => this.stop();
  }

  private restring: () => void;

  get active() { return this.index >= 0; }

  get seen() {
    try { return !!localStorage.getItem(SEEN); } catch { return false; }
  }

  begin() {
    this.el.hidden = false;
    this.go(0);
  }

  stop() {
    if (!this.active) return;
    this.index = -1;
    this.el.hidden = true;
    this.restring();
    try { localStorage.setItem(SEEN, '1'); } catch { /* will be offered again */ }
  }

  private go(index: number) {
    if (index >= this.steps.length) return this.stop();
    this.index = index;
    this.finishedAt = 0;
    this.shown = '';
    const step = this.steps[index];
    this.setMode(step.mode);
    step.enter?.();
    this.start = this.progress();
    this.el.querySelector('.step')!.textContent = `${index + 1}/${this.steps.length}`;
    this.el.querySelector('b')!.textContent = step.title;
    this.el.querySelector('span')!.textContent = (!this.start.camera && step.mouse) || step.text;
    this.el.classList.remove('done');
  }

  /** Call every frame; `t` in seconds. */
  update(t: number) {
    if (!this.active) return;
    const step = this.steps[this.index];
    if (this.finishedAt) {
      if (t - this.finishedAt > 1.4) this.go(this.index + 1);
      return;
    }
    const count = Math.max(0, Math.min(step.goal, step.done(this.progress(), this.start)));
    const key = `${this.index}:${count}`;
    if (key === this.shown) return;
    this.shown = key;
    this.el.querySelector<HTMLElement>('.meter i')!.style.width = `${(count / step.goal) * 100}%`;
    if (count >= step.goal) {
      this.finishedAt = t;
      this.el.classList.add('done');
      this.el.querySelector('b')!.textContent = 'Nice!';
    }
  }
}
