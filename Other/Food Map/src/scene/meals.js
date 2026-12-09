/* Phase 9: user-defined meals rendered as torus rings at the gram-weighted
 * centroid of each meal's ingredients, with thin desaturated connector
 * lines from the ring to each ingredient sphere.
 *
 * Visibility:
 *   Rings only show when state.viewLevel === 'individual', where the
 *   underlying ingredient spheres exist at the same projection. Aggregate
 *   views (categories/meal-patterns) hide the rings because the ingredient
 *   positions wouldn't correspond to anything on-screen.
 *
 * Position model:
 *   Each ingredient's normalized position depends on the current axis config.
 *   The meal's ring sits at Σ(grams_i · pos_i) / Σ(grams_i) — a true
 *   gram-weighted centroid, which also happens to be where you'd plot
 *   the meal if you treated its per-100g nutrient profile as a ingredient
 *   (since both nutrients and position are linear in the ingredients).
 *
 * Color palette: cycled per meal, so the user can tell two meals apart
 * even if their centroids land near each other.
 */

import * as THREE from 'three';
import { normalizeDataset } from '../core/normalize.js';
import { makeScaleGetter, normalizeUnit } from '../core/unit.js';

const RING_RADIUS         = 0.04;
const RING_TUBE           = 0.008;
const RING_SEGMENTS       = 32;
const RING_TUBE_SEGMENTS  = 8;
const CONNECTOR_OPACITY   = 0.45;

const MEAL_COLORS = [
  '#ff6b6b', '#4ecdc4', '#ffd166', '#a78bfa',
  '#26de81', '#fd9644', '#5bc0de', '#e573b7',
];

function colorForIndex(i) {
  return MEAL_COLORS[i % MEAL_COLORS.length];
}

export function buildMeals(scene, ingredients, axes, ranges) {
  const group = new THREE.Group();
  group.name = 'user-meals';
  scene.add(group);

  // Per-meal { ring, lines, ringMat, lineMat } so we can dispose cleanly.
  const meshesById = new Map();

  let currentAxes = axes;
  let nutrientUnit = '100g';
  let getScale = makeScaleGetter(nutrientUnit);
  let positionsByIngredientId = computePositionsByIngredientId(ingredients, currentAxes);

  function computePositionsByIngredientId(ingredients, axes) {
    const m = new Map();
    // The normaliser rejects an empty list; with no ingredients there is
    // simply nowhere to put a ring.
    if (!Array.isArray(ingredients) || ingredients.length === 0) return m;
    const { positions } = normalizeDataset(ingredients, axes, getScale);
    for (const p of positions) m.set(p.id, p);
    return m;
  }

  function disposeMeal(entry) {
    if (entry.ring) {
      group.remove(entry.ring);
      entry.ring.geometry.dispose();
      entry.ring.material.dispose();
    }
    if (entry.lines) {
      group.remove(entry.lines);
      entry.lines.geometry.dispose();
      entry.lines.material.dispose();
    }
  }

  function update(userMeals) {
    // The list comes from saved or imported state; a missing list or a
    // malformed entry must not take the scene down with it.
    const meals = (Array.isArray(userMeals) ? userMeals : []).filter(m => m && m.id);

    // Remove rings whose meals are gone.
    for (const [id, entry] of meshesById) {
      if (!meals.find(m => m.id === id)) {
        disposeMeal(entry);
        meshesById.delete(id);
      }
    }

    meals.forEach((meal, index) => {
      const centroid = computeCentroid(meal, positionsByIngredientId);
      let entry = meshesById.get(meal.id);

      if (!centroid) {
        // No ingredients with valid positions — drop any existing ring.
        if (entry) { disposeMeal(entry); meshesById.delete(meal.id); }
        return;
      }

      const colorHex = colorForIndex(index);

      if (!entry) {
        const ringGeometry = new THREE.TorusGeometry(
          RING_RADIUS, RING_TUBE, RING_TUBE_SEGMENTS, RING_SEGMENTS,
        );
        const ringMaterial = new THREE.MeshBasicMaterial({ color: colorHex });
        const ring = new THREE.Mesh(ringGeometry, ringMaterial);
        ring.name = `meal-ring-${meal.id}`;
        group.add(ring);

        const lineMaterial = new THREE.LineBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: CONNECTOR_OPACITY,
        });
        // Starts empty; the connector geometry is built below on every update.
        const lines = new THREE.LineSegments(new THREE.BufferGeometry(), lineMaterial);
        lines.name = `meal-lines-${meal.id}`;
        group.add(lines);

        entry = { ring, lines };
        meshesById.set(meal.id, entry);
      } else {
        // Keep the same color across re-renders even if index shifts —
        // simplest is to recolor whenever the user reorders meals.
        entry.ring.material.color.set(colorHex);
        entry.lines.material.color.set(colorHex);
      }

      entry.ring.position.set(centroid.x, centroid.y, centroid.z);
      entry.ring.lookAt(centroid.x + 1, centroid.y, centroid.z);

      // Connector lines: from centroid to each ingredient's position.
      const segmentVerts = [];
      for (const ing of mealIngredients(meal)) {
        const p = positionsByIngredientId.get(ing.ingredientId);
        if (!p) continue;
        segmentVerts.push(centroid.x, centroid.y, centroid.z);
        segmentVerts.push(p.x, p.y, p.z);
      }
      // A fresh geometry per update, with the old one disposed: swapping
      // only the attribute would strand the previous vertex buffer on the
      // GPU until the garbage collector happened to reach it.
      entry.lines.geometry.dispose();
      const lineGeometry = new THREE.BufferGeometry();
      lineGeometry.setAttribute('position',
        new THREE.BufferAttribute(new Float32Array(segmentVerts), 3));
      lineGeometry.computeBoundingSphere();
      entry.lines.geometry = lineGeometry;
    });
  }

  function setAxes(newAxes) {
    currentAxes = newAxes;
    positionsByIngredientId = computePositionsByIngredientId(ingredients, currentAxes);
    // Caller is responsible for invoking update(meals) after axes change.
  }

  /* Phase 40 round 10: per-100g vs per-serving toggle. Same idea as
   * points.js — recompute the per-ingredient projected positions
   * because the centroid math is linear in those positions. */
  function setNutrientUnit(unit) {
    const next = normalizeUnit(unit);
    if (nutrientUnit === next) return;
    nutrientUnit = next;
    getScale = makeScaleGetter(nutrientUnit);
    positionsByIngredientId = computePositionsByIngredientId(ingredients, currentAxes);
  }

  function setVisible(v) {
    group.visible = !!v;
  }

  function dispose() {
    for (const [, entry] of meshesById) disposeMeal(entry);
    meshesById.clear();
    scene.remove(group);
  }

  return { group, update, setAxes, setVisible, setNutrientUnit, dispose };
}

/* A meal's gram-weighted ingredient list. Meals saved as a set of
 * categories (a Remix saved in Categories mode) carry no `ingredients` at
 * all; they have no ingredient dots to sit between, so they get no ring. */
function mealIngredients(meal) {
  return Array.isArray(meal.ingredients) ? meal.ingredients.filter(Boolean) : [];
}

function computeCentroid(meal, positionsByIngredientId) {
  let sumGrams = 0;
  let cx = 0, cy = 0, cz = 0;
  for (const ing of mealIngredients(meal)) {
    const pos = positionsByIngredientId.get(ing.ingredientId);
    // A non-numeric weight would turn the whole centroid into NaN.
    const grams = Number(ing.grams);
    if (!pos || !(grams > 0)) continue;
    cx += grams * pos.x;
    cy += grams * pos.y;
    cz += grams * pos.z;
    sumGrams += grams;
  }
  if (sumGrams <= 0) return null;
  return { x: cx / sumGrams, y: cy / sumGrams, z: cz / sumGrams };
}
