import Image from "next/image";
import { menuImagePath } from "@pizzaos/domain";
import { useState, type ReactNode } from "react";
import styles from "./operational-catalog.module.css";

export interface MenuPhotoContent {
  photo: ReactNode;
  uploadControl: ReactNode;
  removeControl: ReactNode;
}

export function MenuProductPhoto({ storeId, name, imageId, onUpload, onRemove, imageGenerator }: {
  storeId: string;
  name: string;
  imageId?: string;
  onUpload: (file: File) => void;
  onRemove: () => void;
  imageGenerator?: (content: MenuPhotoContent) => ReactNode;
}) {
  const [failedImage, setFailedImage] = useState<string>();
  const source = imageId ? menuImagePath(storeId, imageId) : undefined;
  const content: MenuPhotoContent = {
    photo: source && failedImage !== source
      ? <Image src={source} alt={`Foto di ${name || "prodotto"}`} width={480} height={480}
        unoptimized className={styles.photoPreview} onError={() => setFailedImage(source)} />
      : <div className={styles.photoPlaceholder} role="img" aria-label="Nessuna foto disponibile">
        <svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="3" y="3" width="18" height="18" rx="3" />
          <circle cx="8" cy="8" r="1.5" /><path d="m3 17 5-5 4 4 4-6 5 7" />
        </svg><span>Nessuna foto disponibile</span>
      </div>,
    uploadControl: <label className={styles.photoUpload}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6" />
      </svg>Carica foto
      <input aria-label="Carica foto del prodotto" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
        const file = event.currentTarget.files?.[0];
        if (file) onUpload(file);
        event.currentTarget.value = "";
      }} />
    </label>,
    removeControl: imageId ? <button className={styles.photoRemove} type="button" onClick={onRemove}>Rimuovi foto</button> : null
  };
  return <section className={styles.photoCard} aria-label="Foto del prodotto">
    <h4>Foto del prodotto</h4>
    {imageGenerator?.(content) ?? <>{content.photo}<div className={styles.photoActions}>{content.uploadControl}</div>
      <p className={styles.photoHint}>JPEG, PNG o WebP · massimo 2 MB</p>{content.removeControl}</>}
  </section>;
}
