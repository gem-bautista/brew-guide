/** Shown wherever the user lands after a change that the browser refused to save, most likely because photos filled its storage. */
export function StorageWarning() {
  return (
    <p role="alert" className="mt-3 rounded-2xl bg-accent-tint px-4 py-3 text-[15px]">
      Your latest change could not be saved because this browser&rsquo;s storage is full. Remove a photo from one of your recipes, or save a backup from Settings.
    </p>
  )
}
