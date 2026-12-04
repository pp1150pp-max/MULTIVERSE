// Chat on screen (owner 2026-12-04): the /admin card's checks (BalanceTuning.chatFade, src/shared/chatFadeTuning.ts).
import { finish, ok } from './check';
import { balanceChanges, checkBalance, codeBalance, mergeBalance } from '../src/shared/balance';

const c = codeBalance().chatFade;
ok(c.on && c.hover && c.chatSec === 60 && c.sysSec === 15 && c.lines === 9, 'code defaults: on, hover, 60 s / 15 s, 9 lines');
const t1 = checkBalance({ chatFade: { chatSec: 30, hover: false } }, true);
ok('tuning' in t1 && t1.tuning?.chatFade?.chatSec === 30 && t1.tuning.chatFade.hover === false, 'changed values are saved (and the key is known)');
const t2 = checkBalance({ chatFade: { chatSec: 60, sysSec: 15, lines: 9, on: true } }, true);
ok('tuning' in t2 && t2.tuning?.chatFade === undefined, 'code values are not saved');
ok('error' in checkBalance({ chatFade: { chatSec: 2 } }, true), 'chat seconds below the range are refused');
ok('error' in checkBalance({ chatFade: { lines: 50 } }, true), 'too many lines are refused');
ok('error' in checkBalance({ chatFade: { on: 'yes' } }, true), 'a non-boolean switch is refused');
ok('error' in checkBalance({ chatFade: { other: 1 } }, true), 'an unknown key is refused');
ok(mergeBalance({ chatFade: { lines: 5 } }).chatFade.lines === 5, 'merged config uses the saved value');
ok(mergeBalance({}).chatFade.sysSec === 15, 'unset = the code value');
ok(balanceChanges({}, { chatFade: { on: false } }).includes('แชท'), 'the change makes a Thai audit line');
finish('chat-fade');
