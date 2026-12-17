/** Keyboard + mouse state, polled once per frame. Codes are KeyboardEvent.code values. */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  mouseDown = false;
  mouseClicked = false;

  constructor(target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => {
      this.down.clear();
      this.mouseDown = false;
    });
    target.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.mouseDown = true;
      this.mouseClicked = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
  }

  /** Hold or release a key from the on-screen controls. */
  setKey(code: string, on: boolean) {
    if (on) {
      if (!this.down.has(code)) this.pressed.add(code);
      this.down.add(code);
    } else this.down.delete(code);
  }

  /** A single key press from the on-screen controls. */
  press(code: string) {
    this.pressed.add(code);
  }

  /** The fire button: the mouse button, held or released. */
  setFire(on: boolean) {
    if (on && !this.mouseDown) this.mouseClicked = true;
    this.mouseDown = on;
  }

  isDown(code: string) {
    return this.down.has(code);
  }

  wasPressed(code: string) {
    return this.pressed.has(code);
  }

  endFrame() {
    this.pressed.clear();
    this.mouseClicked = false;
  }
}
