import { useState } from "react";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextField } from "../../ui/Field";

export function RenameDialog({ name, onRename, onClose }: {
  name: string; onRename: (name: string) => void; onClose: () => void;
}) {
  const [value, setValue] = useState(name);
  const save = () => { if (value.trim()) { onRename(value.trim()); onClose(); } };
  return (
    <Dialog title="Rename world" onClose={onClose} actions={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button kind="main" disabled={!value.trim()} onClick={save}>Rename</Button>
    </>}>
      <TextField label="Name" value={value} maxLength={60} autoFocus onChange={setValue}
        onFocus={(event) => event.target.select()} onKeyDown={(event) => { if (event.key === "Enter") save(); }} />
    </Dialog>
  );
}
