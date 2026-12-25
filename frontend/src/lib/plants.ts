import broadleaf from "../assets/tiles/broadleaf.jpg";
import grass from "../assets/tiles/grass.jpg";
import moss from "../assets/tiles/moss.jpg";
import pine from "../assets/tiles/pine.jpg";
import shrub from "../assets/tiles/shrub.jpg";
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
  { value: "shrub", label: "Shrub", size: [1.2, 1.8], count: 8, color: "#6a8f45", picture: shrub },
  { value: "grass", label: "Grass", size: [0.6, 0.8], count: 16, color: "#7c9b4a", picture: grass },
  { value: "moss", label: "Moss", size: [0.2, 1.2], count: 12, color: "#6f8f3f", picture: moss },
];
