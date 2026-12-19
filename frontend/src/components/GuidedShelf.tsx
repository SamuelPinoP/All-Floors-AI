import type { Preview } from "../types";
import { Layers } from "./Icons";
import { AssetArtwork } from "./AssetArtwork";

interface Props {
  preview: Preview | null;
  onCategory: (category: string) => void;
  onTerrain: () => void;
  onOpenAssets: () => void;
}

export function GuidedShelf({ preview, onCategory, onTerrain, onOpenAssets }: Props) {
  if (!preview) return null;
  const categories = [...new Set(preview.objects.map((object) => object.category))].sort();
  return (
    <section className="guided-shelf" aria-label="World asset library">
      <div className="shelf-heading">
        <span><Layers size={15} /> World assets</span>
        <button className="asset-library-trigger" onClick={onOpenAssets}>Asset library</button>
      </div>
      <div className="shelf-items">
        <button onClick={onTerrain}>
          <span className="shelf-art terrain-art"><AssetArtwork category="Terrain" /></span>
          <span>Terrain <small>Heightfield</small></span>
        </button>
        {categories.map((category) => {
          const count = preview.objects.filter((object) => object.category === category).length;
          return (
            <button key={category} onClick={() => onCategory(category)}>
              <span className="shelf-art"><AssetArtwork category={category} /></span>
              <span>{category} <small>{count} in scene</small></span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
