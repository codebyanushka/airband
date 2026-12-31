// One Euro filter (Casiez, Roussel & Vogel, CHI 2012): smooth when still, responsive when fast.
const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

export class OneEuro {
  private value: number | null = null;
  private deriv = 0;

  constructor(private minCutoff = 2, private beta = 0.02) {}

  filter(x: number, dt: number): number {
    if (this.value === null) return (this.value = x);
    this.deriv += alpha(1, dt) * ((x - this.value) / dt - this.deriv);
    this.value += alpha(this.minCutoff + this.beta * Math.abs(this.deriv), dt) * (x - this.value);
    return this.value;
  }
}
