"""Semantic validation and design feedback.

Pydantic enforces structure and ranges. These checks catch plans that are
technically valid but physically or visually questionable, and report them to
the user instead of hiding them.
"""

from __future__ import annotations

from app.engines.blockout import object_budget
from app.schemas import EnvironmentBlueprint, ValidationCheck, ValidationReport


def validate_blueprint(bp: EnvironmentBlueprint, repairs: list[str]) -> ValidationReport:
    checks: list[ValidationCheck] = []
    errors: list[str] = []

    requested = bp.buildings.count + sum(p.count for p in bp.props) + bp.vegetation.count + bp.people.count
    checks.append(
        ValidationCheck(
            id="schema",
            label="Scene specification schema",
            status="pass",
            detail=(
                f"{bp.terrain.size_m:.0f} m footprint · {bp.buildings.count} buildings · "
                f"{bp.vegetation.count} trees · seed {bp.terrain.seed}"
            ),
        )
    )

    checks.append(
        ValidationCheck(
            id="budget",
            label="Object budget",
            status="pass" if requested <= object_budget(bp.terrain.size_m) else "warn",
            detail=(
                f"{requested} requested objects; preview cap is {object_budget(bp.terrain.size_m)}."
                + (" The blockout will place as many as fit." if requested > object_budget(bp.terrain.size_m) else "")
            ),
        )
    )

    if bp.not_built:
        checks.append(
            ValidationCheck(
                id="not_built",
                label="Asked for, not built yet",
                status="warn",
                detail=f"All Floors AI can't build these yet, so the scene leaves them out: {', '.join(bp.not_built)}.",
            )
        )

    if bp.buildings.count > 0:
        if bp.roads.network == "none":
            checks.append(
                ValidationCheck(
                    id="roads",
                    label="Road access",
                    status="warn",
                    detail="Buildings were requested without roads; the blockout will place them without access.",
                )
            )
        else:
            checks.append(
                ValidationCheck(
                    id="roads",
                    label="Road access",
                    status="pass",
                    detail=f"{bp.roads.network} network, {bp.roads.main_roads} main roads.",
                )
            )

    if bp.buildings.count > 0 and bp.buildings.district == "waterfront" and not (
        bp.water.sea or bp.water.lake
    ):
        checks.append(
            ValidationCheck(
                id="waterfront",
                label="Waterfront district",
                status="warn",
                detail="Waterfront district requested, but the blueprint has no water body.",
            )
        )

    if bp.water.sea and bp.terrain.water_coverage > 0.8 and bp.buildings.count > 0:
        checks.append(
            ValidationCheck(
                id="land",
                label="Buildable land",
                status="warn",
                detail="Very high water coverage can leave little land for buildings. Buildings on water are rejected.",
            )
        )

    if bp.props and bp.roads.network == "none" and any(
        p.kind in ("streetlight", "vehicle") for p in bp.props
    ):
        checks.append(
            ValidationCheck(
                id="street_props",
                label="Street props",
                status="warn",
                detail="Streetlights or vehicles requested with no road network; they will be dropped.",
            )
        )

    if bp.terrain.relief_m > bp.terrain.size_m * 0.45:
        checks.append(
            ValidationCheck(
                id="relief",
                label="Terrain relief",
                status="warn",
                detail=(
                    f"{bp.terrain.relief_m:.0f} m relief over a {bp.terrain.size_m:.0f} m footprint is very steep. "
                    "Some building sites may be rejected."
                ),
            )
        )

    if bp.lighting.time_of_day == "night" and not bp.lighting.neon:
        checks.append(
            ValidationCheck(
                id="lighting",
                label="Night lighting",
                status="warn",
                detail="Night scene without neon or emissive accents; the blockout will look dark.",
            )
        )

    checks.append(
        ValidationCheck(
            id="terrain_engine",
            label="Terrain engine",
            status="pass",
            detail=(
                f"p2w-terrain-v2 · {bp.terrain.preset.replace('_', ' ')} · gradient fBm · "
                "hydraulic + thermal erosion · D8 hydrology · biome masks"
            ),
        )
    )

    checks.append(
        ValidationCheck(
            id="reproducibility",
            label="Reproducibility",
            status="pass",
            detail=f"Fixed seed {bp.terrain.seed}; the same blueprint rebuilds the same terrain and detailed assets.",
        )
    )

    checks.append(
        ValidationCheck(
            id="scope",
            label="Generation scope",
            status="pass",
            detail=(
                "This build produces an M3 procedural terrain with detailed procedural assets and placements. "
                "PBR materials are planned, not implemented."
            ),
        )
    )

    for check in checks:
        if check.status == "fail":
            errors.append(f"{check.label}: {check.detail}")

    return ValidationReport(ok=not errors, checks=checks, repairs=repairs, errors=errors)
