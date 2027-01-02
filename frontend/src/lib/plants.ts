import apple from "../assets/tiles/apple.jpg";
import birch from "../assets/tiles/birch.jpg";
import broadleaf from "../assets/tiles/broadleaf.jpg";
import grass from "../assets/tiles/grass.jpg";
import moss from "../assets/tiles/moss.jpg";
import oak from "../assets/tiles/oak.jpg";
import pine from "../assets/tiles/pine.jpg";
import poplar from "../assets/tiles/poplar.jpg";
import shrub from "../assets/tiles/shrub.jpg";
import willow from "../assets/tiles/willow.jpg";
import type { FoliageSettings } from "../types";

export interface PlantKind {
  value: FoliageSettings["species"];
  label: string;
  /** Usual height and width, in metres. */
  size: [height: number, width: number];
  /** How many to plant with one touch of the brush. */
  count: number;
  color: string;
  /** One that this studio grew. */
  picture: string;
}

export const PLANTS: readonly PlantKind[] = [
  { value: "broadleaf", label: "Broadleaf", size: [6, 4], count: 4, color: "#598342", picture: broadleaf },
  { value: "pine", label: "Pine", size: [9, 3], count: 5, color: "#3f6b3c", picture: pine },
  // As large as the studio draws a grown one. Smaller ones grow up as young trees, larger ones as old ones.
  { value: "oak", label: "Oak", size: [12, 13], count: 2, color: "#4d6b35", picture: oak },
  { value: "birch", label: "Birch", size: [14, 6.2], count: 4, color: "#73904a", picture: birch },
  { value: "willow", label: "Willow", size: [10.5, 12], count: 2, color: "#87994f", picture: willow },
  { value: "poplar", label: "Poplar", size: [18, 4], count: 4, color: "#55773f", picture: poplar },
  { value: "apple", label: "Apple tree", size: [5, 5.8], count: 3, color: "#587c3d", picture: apple },
  { value: "shrub", label: "Shrub", size: [1.2, 1.8], count: 8, color: "#6a8f45", picture: shrub },
  { value: "grass", label: "Grass", size: [0.6, 0.8], count: 16, color: "#7c9b4a", picture: grass },
  { value: "moss", label: "Moss", size: [0.2, 1.2], count: 12, color: "#6f8f3f", picture: moss },
];
