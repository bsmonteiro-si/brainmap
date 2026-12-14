# Folder delete trashes ignored contents one file at a time under the slot lock

`delete_remaining_files_recursive` calls `trash::delete` per file. Deleting a project folder that contains a `.venv` (98,918 files in the dissertation workspace) means that many trash operations while the slot lock is held, and the dialog can only say that ignored contents "are not counted". Trashing the directory as one item would be one operation and one entry in the Trash.

Untested how long the current path takes on a large ignored directory.
