import { runHelp } from '../commands/help.js';

export async function onMessage(services, message) {
  await Promise.all([services.protection.handle(message), runHelp(services, message)]);
}

/** Pictures can be added by an edit, and link previews always arrive this way. */
export async function onMessageEdit({ protection }, _before, after) {
  await protection.handle(after.partial ? await after.fetch() : after);
}
