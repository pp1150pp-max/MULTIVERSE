// EXP numbers on the bar (owner 2026-12-01): the /admin switch's checks and what the bar may say.
import { finish, ok } from './check';
import { balanceChanges, checkBalance, codeBalance, mergeBalance } from '../src/shared/balance';
import { expLabels } from '../src/client/expText';

ok(codeBalance().expNum === true, 'code default: on');
const t1 = checkBalance({ expNum: false }, true);
ok('tuning' in t1 && t1.tuning?.expNum === false, 'switch off is saved');
const t2 = checkBalance({ expNum: true }, true);
ok('tuning' in t2 && t2.tuning?.expNum === undefined, 'on (the code value) is not saved');
ok('error' in checkBalance({ expNum: 'no' }, true), 'a non-boolean is refused');
ok(mergeBalance({ expNum: false }).expNum === false, 'merged config uses the saved value');
ok(mergeBalance({}).expNum === true, 'unset = the code value');
ok(balanceChanges({}, { expNum: false }).includes('EXP'), 'the change makes a Thai audit line');

const [wide, short, pct] = expLabels(12, 12345, 50800);
ok(wide === 'EXP 12,345 / 50,800 (24.3%)', 'full numbers with thousands separators');
ok(short === 'EXP 12.3K / 50.8K (24.3%)', 'short form for a narrow bar');
ok(pct === 'EXP 24.3%', 'percent only as the last resort');
ok(expLabels(79, 3_980_000, 4_000_000)[1] === 'EXP 3.98M / 4M (99.5%)', 'millions shorten to M');
ok(expLabels(80, 500, 1000).join() === 'EXP MAX', 'level cap says MAX');
finish('exp-num');
