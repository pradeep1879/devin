import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { toast } from "sonner";
import { api } from "../../services/api/client";

type ProjectFile = File & { webkitRelativePath: string };

export function FolderUploadPanel() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [progress, setProgress] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const queryClient = useQueryClient();
  const totalSize = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);
  const oversizedFile = files.find((file) => file.size > 25 * 1024 * 1024);
  const folderName = files[0]?.webkitRelativePath.split("/")[0] ?? "";
  const upload = useMutation({
    mutationFn: async () => {
      if (!folderName) throw new Error("Choose a folder first");
      const body = new FormData();
      body.append("projectName", folderName);
      body.append("relativePaths", JSON.stringify(files.map((file) => file.webkitRelativePath)));
      files.forEach((file) => body.append("files", file, file.name));
      controller.current = new AbortController();
      return api.post("/uploads", body, {
        signal: controller.current.signal,
        onUploadProgress: (event) => setProgress(event.total ? Math.round((event.loaded / event.total) * 100) : 0),
      });
    },
    onSuccess: async () => { toast.success("Folder uploaded and project created"); setFiles([]); setProgress(0); if (inputRef.current) inputRef.current.value = ""; await queryClient.invalidateQueries({ queryKey: ["projects"] }); },
    onError: (error) => { if (!axios.isCancel(error) && !axios.isAxiosError(error)) toast.error("Folder upload failed. Check the selected folder and try again."); },
    onSettled: () => { controller.current = null; },
  });

  function chooseFolder(event: React.ChangeEvent<HTMLInputElement>) {
    setFiles(Array.from(event.target.files ?? []) as ProjectFile[]);
    setProgress(0);
  }

  return (
    <section className="panel">
      <div className="panel-heading"><div><p className="eyebrow">SOURCE 02</p><h2>Upload a folder</h2></div><span className="icon-chip">↥</span></div>
      <p className="muted">Upload a local project folder with its nested structure preserved.</p>
      <input ref={(element) => { inputRef.current = element; element?.setAttribute("webkitdirectory", ""); }} className="sr-only" type="file" multiple onChange={chooseFolder} />
      <button className="button button-secondary" onClick={() => inputRef.current?.click()} disabled={upload.isPending}>Choose project folder<span>⌘K</span></button>
      {files.length > 0 && <div className="upload-summary">
        <div className="upload-meta"><strong>{folderName}</strong><span>{files.length} files · {formatBytes(totalSize)}</span></div>
        <div className="file-list">{files.slice(0, 5).map((file) => <div className="file-row" key={file.webkitRelativePath}><span>▤</span><span>{file.webkitRelativePath}</span><small>{formatBytes(file.size)}</small></div>)}{files.length > 5 && <small className="muted">and {files.length - 5} more files</small>}</div>
        {upload.isPending && <div className="progress-wrap"><div className="progress-track"><span style={{ width: `${progress}%` }} /></div><small>{progress}% uploaded</small></div>}
        <div className="upload-actions"><button className="button button-primary" disabled={upload.isPending || totalSize > 100 * 1024 * 1024 || files.length > 200 || Boolean(oversizedFile)} onClick={() => upload.mutate()}>{upload.isPending ? "Uploading…" : "Create project"}</button><button className="text-button" onClick={() => { if (upload.isPending) controller.current?.abort(); else { setFiles([]); if (inputRef.current) inputRef.current.value = ""; } }}>{upload.isPending ? "Cancel upload" : "Remove"}</button></div>
        {totalSize > 100 * 1024 * 1024 && <small className="error-text">Folder exceeds the 100 MB limit.</small>}
        {oversizedFile && <small className="error-text">{oversizedFile.name} exceeds the 25 MB per-file limit.</small>}
        {files.length > 200 && <small className="error-text">Choose at most 200 files.</small>}
      </div>}
    </section>
  );
}

function formatBytes(size: number) {
  if (size < 1024) return `${size} B`;
  const units = ["KB", "MB", "GB"];
  let value = size / 1024;
  let unit = units[0]!;
  for (const candidate of units) { if (value < 1024) break; value /= 1024; unit = candidate; }
  return `${value.toFixed(1)} ${unit}`;
}
