// The rig editor page (rig-editor.html), opened by `npm run rig-editor` on the owner's computer only
// (tools/rig-editor.config.ts). Not part of the game's build and not on the real server.
import { mountRigEditor, type RigFiles } from './editor';

const RIG = 'sword';

/** The local file API (tools/rig-editor.config.ts): reads / writes public/assets/sprites/player/<id>_rig/rig.json. */
const files: RigFiles = {
  async load() {
    const r = await fetch(`/rig-api/rigs/${RIG}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    return r.text();
  },
  async save(text) {
    const r = await fetch(`/rig-api/rigs/${RIG}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: text });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  },
};

const root = document.getElementById('app')!;
mountRigEditor(root, files).catch((e: Error) => {
  root.textContent = `เปิดตัวแก้ไม่ได้: ${e.message} (เปิดผ่าน npm run rig-editor เท่านั้น)`;
});
