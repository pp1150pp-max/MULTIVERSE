// The all-in-one backpack menu switch (owner 2026-12-10: off in code): the /admin setting's checks. It only changes how the
// bag window looks (browser side), nothing is saved in the character.
import { finish, ok } from './check';
import { balanceChanges, checkBalance, codeBalance, mergeBalance } from '../src/shared/balance';

ok(codeBalance().allInOneMenu === false, 'code default: off');
const t1 = checkBalance({ allInOneMenu: true }, true);
ok('tuning' in t1 && t1.tuning?.allInOneMenu === true, 'switch on is saved');
const t2 = checkBalance({ allInOneMenu: false }, true);
ok('tuning' in t2 && t2.tuning?.allInOneMenu === undefined, 'off (the code value) is not saved');
ok('error' in checkBalance({ allInOneMenu: 'yes' }, true), 'a switch that is not on/off refused');
ok(mergeBalance({ allInOneMenu: true }).allInOneMenu === true, 'merged config uses the saved value');
ok(mergeBalance({}).allInOneMenu === false, 'unset = the code value');
ok(balanceChanges({}, { allInOneMenu: true }).includes('เมนูรวม'), 'the change makes a Thai audit line');

finish('all-in-one-menu');
