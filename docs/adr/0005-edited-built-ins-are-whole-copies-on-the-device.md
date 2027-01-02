# Edited built-ins are whole copies kept on the device

Anyone can edit a Built-in recipe directly, and the change is theirs alone. We save the whole changed Recipe on their device and show it in place of the original, rather than adding accounts and a server, or storing only the changed fields. An app update therefore never alters an Edited recipe, and Reset simply drops the copy, which reveals the newest original. Merging field by field was rejected: a corrected time beside the user's own water amount makes a brew nobody has tested.

## Consequences

- Edits do not reach the user's other devices except through a backup file. If an imported edit clashes with one already on the device, both are kept: the device's stays in place and the imported one becomes a separate Personal recipe.
- The user is not told when the original behind their edit was corrected.
- An Edited recipe keeps its Author but says it was edited and is "based on" the source, so changed numbers are never presented as the Author's.
