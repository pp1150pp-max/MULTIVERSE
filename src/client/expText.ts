// The words on the EXP bar (owner 2026-12-01, docs/systems/world-and-ui.md): "EXP 12,345 / 50,800 (24.3%)".
// Switch: Balance.expNum (off = the percent only, as before). A bar too narrow for that gets a shorter form.
import { currentBalance } from '../shared/balance';
import { MAX_LEVEL } from '../shared/formulas';

const full = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });

/** What the bar may say, widest first. */
export function expLabels(level: number, exp: number, need: number): string[] {
  const pct = `${((exp / need) * 100).toFixed(1)}%`;
  if (!currentBalance().expNum) return [`EXP ${pct}`];
  if (level >= MAX_LEVEL) return ['EXP MAX'];
  const held = Math.floor(exp);
  return [
    `EXP ${full.format(held)} / ${full.format(need)} (${pct})`,
    `EXP ${short.format(held)} / ${short.format(need)} (${pct})`,
    `EXP ${pct}`,
  ];
}

/** Puts the first label that fits on the bar; measures again only when the labels or the bar's size change. */
export class ExpText {
  private labels: string[] = [];
  private key = '';

  constructor(bar: HTMLElement, private readonly el: HTMLElement) {
    // Also fires when a hidden HUD is shown, and when "จัดหน้าจอเกม" or the screen resizes the bar.
    new ResizeObserver(() => this.fit()).observe(bar);
  }

  show(labels: string[]): void {
    const key = labels.join('\n');
    if (key === this.key) return;
    this.key = key;
    this.labels = labels;
    this.fit();
  }

  private fit(): void {
    const { el, labels } = this;
    if (!labels.length) return;
    // A single label (percent only, MAX, the boss gate) is shown as it always was.
    const choosing = labels.length > 1;
    el.classList.toggle('exp-num', choosing);
    // Each label at the normal size, then the short one in small letters before dropping the numbers.
    const tries: [string, boolean][] = choosing
      ? [[labels[0], false], [labels[1], false], [labels[1], true], [labels[2], true]]
      : [[labels[0], false]];
    for (const [text, tight] of tries) {
      el.classList.toggle('exp-tight', tight);
      el.textContent = text;
      if (!choosing || el.scrollWidth <= el.clientWidth) return;
    }
  }
}
