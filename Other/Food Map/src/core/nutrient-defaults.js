/* Default axis-constraint windows per nutrient and per unit.
 *
 * The per-100g envelopes are round numbers, so quartile tick labels read
 * as round numbers. The per-serving envelopes are separate because a meal
 * serving is several times 100 g, so the per-100g envelopes would push
 * meals off the cube; the serving values hold typical meals without
 * crowding ingredients.
 *
 * `defaultConstraintFor(nutrient, ranges)` returns the per-100g window
 * widened by the dataset's own min/max where the preset is narrower.
 * `defaultConstraintForServing(nutrient, ranges)` does NOT widen:
 * `ranges` holds per-100g values, which mean nothing against a
 * per-serving window. The dataset range is used only for a nutrient
 * that has no preset.
 */

export const AXIS_CONSTRAINT_DEFAULTS = {
  calories:      { min: 0, max: 1000  }, // dataset max 902
  carbs:         { min: 0, max: 100   }, // dataset max 100
  net_carbs:     { min: 0, max: 100   }, // derived: carbs − fiber − non-impact carbs
  protein:       { min: 0, max: 110   }, // ingredients max 86; meals can reach ~107 (cheeseburger soup)
  fiber:         { min: 0, max: 100   }, // dataset max 78
  fat:           { min: 0, max: 100   }, // dataset max 100
  sodium:        { min: 0, max: 40000 }, // dataset max 38758 (salt-table after Phase 15)
  sugar:         { min: 0, max: 100   }, // dataset max 100
  saturated_fat: { min: 0, max: 100   }, // dataset max 82.5
  // Ordinary foods hold 0–10 mg; dried herbs and spices reach 40–124 mg
  // (dried thyme is the maximum). 100 keeps the cube readable, and
  // defaultConstraintFor widens it to the dataset maximum, so the herbs
  // stay inside.
  iron:          { min: 0, max: 100   },
};

export const AXIS_CONSTRAINT_DEFAULTS_SERVING = {
  calories:      { min: 0, max: 2000  },
  carbs:         { min: 0, max: 200   },
  net_carbs:     { min: 0, max: 200   },
  protein:       { min: 0, max: 110   }, // ingredients max 86; meals can reach ~107 (cheeseburger soup)
  fiber:         { min: 0, max: 50    },
  fat:           { min: 0, max: 100   },
  sodium:        { min: 0, max: 5000  },
  sugar:         { min: 0, max: 100   },
  saturated_fat: { min: 0, max: 50    },
  // Per-serving iron: typical servings deliver < 5 mg; outlier meals
  // (liver, fortified cereal, dark chocolate) can push 10-15 mg per
  // serving. 25 mg covers comfortably.
  iron:          { min: 0, max: 25    },
};

export function defaultConstraintFor(nutrient, ranges) {
  const fallback = { min: ranges[nutrient].min, max: ranges[nutrient].max };
  const preset = AXIS_CONSTRAINT_DEFAULTS[nutrient];
  if (!preset) return fallback;
  return {
    min: Math.min(preset.min, fallback.min),
    max: Math.max(preset.max, fallback.max),
  };
}

export function defaultConstraintForServing(nutrient, ranges) {
  const preset = AXIS_CONSTRAINT_DEFAULTS_SERVING[nutrient];
  if (preset) return { min: preset.min, max: preset.max };
  const r = ranges[nutrient];
  return r ? { min: r.min, max: r.max } : { min: 0, max: 1 };
}
