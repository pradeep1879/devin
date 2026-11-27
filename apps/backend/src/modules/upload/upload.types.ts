export interface UploadedFile {
  path: string;
  size: number;
  mimetype: string;
}

export interface UploadFileRecord {
  relativePath: string;
  size: bigint;
  mimeType: string | null;
}
