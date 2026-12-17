# Malvidra Grimoire

An original, independent, unofficial Storyteller companion for social-deduction tabletop sessions. It uses a distinct Malvidra-styled interface, user-authored role cards, and no publisher artwork, official scripts, role text, or automated game rules.

## What is included

- Private Storyteller room with a live town circle, ordered seats (up to 20), living/dead state and public join control.
- Players can join from a phone using a shareable room code/link. The host can also add offline seats and send one-time personal invitation links.
- A custom role library with JSON import and export, manual assignments, shuffling the assignments you selected, private reveal, and custom night order.
- Private reminders (including Drunk, Poisoned, Red herring and custom labels), random living-seat reminder helper, host-only notes, and individual messages.
- Day/night phase tracking, a generic nomination and public vote tracker, player ballot buttons, manual proxy recording, and public activity log. The Storyteller decides the actual rules and outcomes.
- Separate public spectator/OBS view. Player responses include only their own revealed role and message. Other roles, reminders, notes and invitations are never returned to public/player responses.
- Reset for a new session while retaining seats and custom role library.

## Run locally

Node.js 20+ (tested with Node.js 24).

```sh
npm start
# http://localhost:8787
npm test
```

The dependency-free local server saves session state to `.local-data/` (gitignored). For phone testing on the same Wi-Fi, open the laptop LAN IP on port 8787. Firewall settings may need adjustment. Local data is not automatically migrated to the deployed Cloudflare environment.

## Cloudflare Workers

The production Worker serves static assets from `public/`. Each town uses its own SQLite-backed Durable Object, via the `ROOMS` binding. No Supabase, Vercel, Discord token, database URL, or manual environment variables are required. Room state persists across Worker requests. Clients synchronize with short polling while the room is open.

```sh
npm install
npx wrangler login
npm run deploy
```

Use the workers.dev URL returned by Wrangler. Wrangler provisions the Durable Object binding through the included migration. Alternatively use Cloudflare Dashboard → Workers & Pages → Create → connect GitHub repository `bayudvr/malvidra-botc-app`, production branch `main`, deploy command `npx wrangler deploy`, root directory `/`. The configuration is in `wrangler.jsonc`. Do not enable preview deployments on `dev` if you want production-only deployment.

## Host workflow

1. Create a town. Share **Invite players**, or add seats manually and copy each personal invite.
2. Open **Role library → Import JSON** during setup. Upload or paste your own script array. A full role object has `id`, `name`, `team`, and `ability`; optional night-order and reminder fields are preserved. A script containing only role IDs needs a matching user-provided role catalog JSON (an array or object containing a `roles` array). Missing definitions are flagged as unresolved and cannot be assigned until resolved. Reimport with a catalog or edit individual pending entries. Imports merge into the library, optionally filling missing supplemental metadata without replacing existing definitions; Export JSON lets you reuse the library in another town. No bundled character database or publisher assets are included.
3. During setup open **Role pool** and choose one role per seat. Optionally set editable category targets and fill the pool randomly from those targets. Unresolved IDs cannot be selected, and duplicate roles are disabled by default. **Assign randomly** privately replaces all seat assignments and leaves them hidden. The host chooses the distribution; no game-specific balance calculation is bundled. Manual assignment and Session tools → Shuffle assigned roles are still available.
4. Reveal roles individually or together. A player sees their own assignment only when revealed. Add private reminders and notes, or send an individual message.
5. In **Night ledger**, preview **First Night** and **Later Nights**. Start the night to check off assigned roles in wake order, review their private instructions and reminders, or jump to a seat. Completion resets each new night. Import a separate night-order JSON object with `firstNight` and/or `otherNight` arrays of role IDs during setup. An imported list sets unlisted referenced roles to order 0 for that phase. Manual roles can be ordered in the editor.
6. Optional: enter a direct HTTPS icon URL in the role editor, or include `icon`, `imageUrl`, or `image` in authorized catalog definitions. Reimporting fills missing icons, reminders and other supplemental fields. The browser loads the image directly, without referrer; the remote host may still learn the client's IP and icon request. Use trusted artwork/CDN links you have permission to display. Missing or broken URLs fall back to original Malvidra monograms. No automatic scraping, asset mirroring or official artwork is included.
7. Open nominations and collect ballots during day.
8. Copy **OBS view** to an OBS Browser Source. This reads only public data, even if the same browser has a saved host session. To capture the full secret grimoire for a private archival stream, use the host view and keep the stream inaccessible to players.
9. Reset to start a fresh session.

## Privacy and limitations

Room codes identify shared public town state; only send them to the intended participants. Host and player bearer keys are randomly generated and kept in browser local storage. Copy the PRIVATE host recovery link from Session tools and store it securely; whoever has the link controls the grimoire. Personal invites can be reissued by the host. Joining can be locked. This first release has no account login, Discord bot/token integration, built-in publisher role database, automatic game adjudication or billing controls; the role library is per room. It is suitable for trusted groups, not a hardened public multi-tenant service. The site does not record audio. Reactive Images and Discord voice can still be managed in OBS separately.

In local development the Node server is intended for trusted local networks; deploy behind HTTPS for remote use.

## Tests

`npm test` covers role privacy, host authorization, one-time invites, room isolation, phase/voting transitions, reset, invalid actions, JSON import/catalog resolution, duplicate detection, and private night instructions.
