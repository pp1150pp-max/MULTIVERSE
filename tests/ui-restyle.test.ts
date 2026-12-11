// The papercraft-object UI switch (owner 2026-12-11: off in code): the /admin setting's checks. It only changes how the
// windows and the HUD look (browser side), nothing is saved in the character.
import { finish, ok } from './check';
import { balanceChanges, checkBalance, codeBalance, mergeBalance } from '../src/shared/balance';

ok(codeBalance().uiRestyle === false, 'code default: off');
const t1 = checkBalance({ uiRestyle: true }, true);
ok('tuning' in t1 && t1.tuning?.uiRestyle === true, 'switch on is saved');
const t2 = checkBalance({ uiRestyle: false }, true);
ok('tuning' in t2 && t2.tuning?.uiRestyle === undefined, 'off (the code value) is not saved');
ok('error' in checkBalance({ uiRestyle: 'yes' }, true), 'a switch that is not on/off refused');
ok(mergeBalance({ uiRestyle: true }).uiRestyle === true, 'merged config uses the saved value');
ok(mergeBalance({}).uiRestyle === false, 'unset = the code value');
ok(balanceChanges({}, { uiRestyle: true }).includes('UI แบบของจริง'), 'the change makes a Thai audit line');

finish('ui-restyle');
