# Unsaved changes

This public feature registers editor state and coordinates the confirmation required before losing unsaved operational changes. Composition mounts `UnsavedChangesProvider` and calls `useConfirmNavigation` for in-place tab/store changes. Editors call `useUnsavedChanges` for dirty, saving and failed states.

Browser unload uses its native prompt; links and history navigation use the approved Italian confirmation. The guard never creates a local draft or asserts that a pending save completed.

`EditorBoundary` forwards registrations to the page guard and provides a local discard check for just its descendants. Closing the embedded rules editor asks about its own draft and leaves the mounted profile draft protected.
