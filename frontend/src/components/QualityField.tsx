import { QUALITY_NAMES, type QualityChoice, type QualityLevel } from "../viewport/quality";
import { FieldGroup, Select } from "../ui/Field";

const LEVELS = Object.keys(QUALITY_NAMES) as QualityLevel[];
const MEANS: Record<QualityChoice, string> = {
  auto: "Picked for this PC. If a world stays slow, it goes down a step by itself.",
  low: "The fastest. Fewer plants and simple shadows, for a PC without a graphics card.",
  medium: "Full lighting and textures, with less grass and fewer distant trees.",
  high: "Everything the world has, for a gaming graphics card.",
  ultra: "Sharper, with more trees and grass farther out. Needs a strong graphics card.",
};

/** How good the picture is. `level` is what Automatic settled on for the open world. */
export function QualityField({ quality, level, disabled, onQuality }: {
  quality: QualityChoice; level?: QualityLevel; disabled?: boolean; onQuality: (choice: QualityChoice) => void;
}) {
  return (
    <FieldGroup title="Picture quality" hint={MEANS[quality]}>
      <Select label="Picture quality" hideLabel value={quality} disabled={disabled} onChange={onQuality} options={[
        { value: "auto", label: quality === "auto" && level ? `Automatic (${QUALITY_NAMES[level]})` : "Automatic" },
        ...LEVELS.map((value) => ({ value, label: QUALITY_NAMES[value] })),
      ]} />
    </FieldGroup>
  );
}
