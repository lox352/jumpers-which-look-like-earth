/*
 * Notes sent from the site (see SendNote), by Web3Forms (web3forms.com),
 * which passes each one on by email to the address its key was made for.
 * The address is never in the site: the key stands for it. The key is no
 * secret - it sends only to that one inbox, as many times as Web3Forms
 * allows in a month - so it is written here for the page to use; with
 * none, the site has no form. It is Jumpers which look like space's key
 * too: the two sites share the inbox, and the month's allowance with it.
 */

/** The site's Web3Forms access key: see above, and the README. */
const KEY = "baa77865-e74b-446f-a62d-ee8dc2fa2ca1";

/** Who a note is from, in its email's subject and sender. */
const SITE = "Jumpers which look like Earth";

/** While the site is worked on, a key named for the purpose, so its notes go elsewhere; or else the site's. */
const key = (): string | undefined => (import.meta.env.VITE_NOTE_KEY as string | undefined) || KEY || undefined;

/** Whether the site can send a note at all. */
export const canSendNotes = (): boolean => key() !== undefined;

export interface Note {
  message: string;
  name?: string;
  /** Where to reply, if anywhere. */
  email?: string;
  /** A link to what the note is about, if it is sent with one. */
  link?: string;
}

/** Sends a note, or throws, saying why it could not, in words to show. */
export const sendNote = async ({ message, name, email, link }: Note): Promise<void> => {
  const access = key();
  if (!access) throw new Error("the site can't send notes yet");
  let reply: Response;
  try {
    reply = await fetch("https://api.web3forms.com/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        access_key: access,
        subject: `A note about ${SITE}`,
        from_name: SITE,
        ...(name ? { name } : {}),
        // Web3Forms makes this the email's reply-to.
        ...(email ? { email } : {}),
        message,
        ...(link ? { link } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("no answer from Web3Forms, which sends it");
  }
  const answer = (await reply.json().catch(() => ({}))) as { success?: unknown; message?: unknown };
  if (reply.ok && answer.success === true) return;
  throw new Error(typeof answer.message === "string" && answer.message ? answer.message.replace(/\.$/, "") : `Web3Forms answered ${reply.status}`);
};
