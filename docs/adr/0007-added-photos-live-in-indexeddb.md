# Added photos live in IndexedDB, and only the disk copy of a recipe knows

localStorage holds about 5 MB, which a few dozen added photos filled. Photos now go to IndexedDB, and the recipe in localStorage names its photo by a `stored:` id. Recipes in memory and in backups still carry the photo itself as a data URL, so the editor, backups, imports and the snapshot of a running Session did not change, and backups made before this still import.

Loading each picture only when its card shows was rejected: every one of those places would have to wait for photos, for a saving of a few megabytes of memory. All photos are read before the first paint instead, so no card changes once it shows.

## Consequences

- Photos saved inside recipes are moved on the next visit. Each is stored and read back before the list is rewritten, so a failure leaves the old list whole and the next visit tries again.
- If IndexedDB fails, a photo stays inside its recipe in localStorage, as before. The person is warned only if that fails too.
- A stored photo is removed after a save once nothing in localStorage names its id. Recipes this version cannot read count as using theirs.
- A photo that cannot be read shows its Brewer's drawing, and the recipe keeps the id.
- Opening the app waits for the photo storage, for at most 5 seconds.
