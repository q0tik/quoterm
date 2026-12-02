// Pixel Office 3d41b9b (orca-pixel-office, MIT: LICENSE beside this file), bundled by
// tools/office/build.ts from tools/office/office.ts and the plugin's sources. Do not edit.
// @plugin/engine/catalog.ts
var TILE = 16;
var FLOORS = ["wood", "parquet", "carpet-red", "carpet-blue", "carpet-green", "tile", "concrete", "marble", "raised"];
var WALLS = ["plain", "navy", "stripes", "rose", "sage", "bare"];
var FURNITURE = {
  desk: { w: 2, h: 1, mount: "floor", blocking: "block", needsId: true, facings: ["up", "down"] },
  "ceo-desk": { w: 3, h: 2, mount: "floor", blocking: "block" },
  chair: { w: 1, h: 1, mount: "floor", blocking: "block", facings: ["up", "down"] },
  armchair: { w: 1, h: 1, mount: "floor", blocking: "block" },
  sofa: { w: 3, h: 1, mount: "floor", blocking: "seat", sizable: { minW: 2, maxW: 5, minH: 1, maxH: 1 } },
  "coffee-table": { w: 2, h: 1, mount: "floor", blocking: "block", sizable: { minW: 1, maxW: 5, minH: 1, maxH: 2 } },
  counter: { w: 1, h: 1, mount: "floor", blocking: "block", sizable: { minW: 1, maxW: 10, minH: 1, maxH: 1 } },
  sink: { w: 1, h: 1, mount: "floor", blocking: "block" },
  stove: { w: 1, h: 1, mount: "floor", blocking: "block" },
  "coffee-machine": { w: 1, h: 1, mount: "floor", blocking: "block" },
  fridge: { w: 1, h: 1, mount: "floor", blocking: "block" },
  "kitchen-table": { w: 2, h: 2, mount: "floor", blocking: "block", sizable: { minW: 1, maxW: 6, minH: 1, maxH: 3 } },
  plant: { w: 1, h: 1, mount: "floor", blocking: "block" },
  "big-plant": { w: 1, h: 1, mount: "floor", blocking: "block" },
  bookshelf: { w: 2, h: 1, mount: "floor", blocking: "block" },
  "water-cooler": { w: 1, h: 1, mount: "floor", blocking: "block" },
  printer: { w: 1, h: 1, mount: "floor", blocking: "block" },
  rug: { w: 2, h: 2, mount: "floor", blocking: "none", sizable: { minW: 1, maxW: 30, minH: 1, maxH: 30 } },
  loveseat: { w: 2, h: 1, mount: "floor", blocking: "block" },
  "server-rack": { w: 1, h: 1, mount: "floor", blocking: "block" },
  trophy: { w: 1, h: 1, mount: "floor", blocking: "block" },
  flowers: { w: 1, h: 1, mount: "floor", blocking: "block" },
  boxes: { w: 1, h: 1, mount: "floor", blocking: "block" },
  ladder: { w: 1, h: 1, mount: "floor", blocking: "block" },
  paint: { w: 1, h: 1, mount: "floor", blocking: "block" },
  aquarium: { w: 2, h: 1, mount: "floor", blocking: "block" },
  "pet-bed": { w: 1, h: 1, mount: "floor", blocking: "none" },
  "pet-bowl": { w: 1, h: 1, mount: "floor", blocking: "none" },
  "bird-cage": { w: 1, h: 1, mount: "floor", blocking: "block" },
  window: { w: 2, h: 1, mount: "wall", blocking: "none", sizable: { minW: 1, maxW: 6, minH: 1, maxH: 1 } },
  whiteboard: { w: 2, h: 1, mount: "wall", blocking: "none" },
  tv: { w: 2, h: 1, mount: "wall", blocking: "none" },
  clock: { w: 1, h: 1, mount: "wall", blocking: "none" },
  picture: { w: 1, h: 1, mount: "wall", blocking: "none" },
  mirror: { w: 1, h: 1, mount: "wall", blocking: "none" },
  chart: { w: 2, h: 1, mount: "wall", blocking: "none" },
  sign: { w: 2, h: 1, mount: "wall", blocking: "none" },
  "notice-board": { w: 2, h: 1, mount: "wall", blocking: "none" },
  "floor-lamp": { w: 1, h: 1, mount: "floor", blocking: "block" },
  "wall-lamp": { w: 1, h: 1, mount: "wall", blocking: "none" },
  "desk-lamp": { w: 1, h: 1, mount: "floor", blocking: "none", onTop: true },
  candles: { w: 1, h: 1, mount: "floor", blocking: "none", onTop: true },
  garland: { w: 4, h: 1, mount: "wall", blocking: "none", sizable: { minW: 1, maxW: 12, minH: 1, maxH: 1 } },
  "neon-sign": { w: 2, h: 1, mount: "wall", blocking: "none" },
  "night-light": { w: 1, h: 1, mount: "floor", blocking: "none" },
  microwave: { w: 1, h: 1, mount: "floor", blocking: "block" },
  "device-stand": { w: 2, h: 1, mount: "floor", blocking: "block" }
};
function isFurnitureType(value) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(FURNITURE, value);
}
var ROOM_KINDS = ["owner", "reception", "clevel", "specialists", "team", "lounge", "corridor", "other"];
var SPOT_KINDS = ["owner-wait", "kitchen", "standby", "sofa", "entrance"];

// @plugin/engine/world.ts
function isObj(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

class Errors {
  list = [];
  add(path, message) {
    if (this.list.length < 50)
      this.list.push(`${path}: ${message}`);
  }
}
function int(errors, obj, key, path, opts = {}) {
  const value = obj[key];
  if (value === undefined && opts.optional)
    return null;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    errors.add(path, `поле «${key}» должно быть целым числом`);
    return null;
  }
  if (opts.min !== undefined && value < opts.min) {
    errors.add(path, `поле «${key}» должно быть не меньше ${opts.min}`);
    return null;
  }
  return value;
}
function str(errors, obj, key, path, optional = false) {
  const value = obj[key];
  if (value === undefined && optional)
    return null;
  if (typeof value !== "string" || value.trim() === "") {
    errors.add(path, `поле «${key}» должно быть непустой строкой`);
    return null;
  }
  return value;
}
function oneOf(errors, obj, key, path, allowed, fallback) {
  const value = obj[key];
  if (value === undefined && fallback !== undefined)
    return fallback;
  if (typeof value !== "string" || !allowed.includes(value)) {
    errors.add(path, `поле «${key}» = ${JSON.stringify(value)}, ожидается одно из: ${allowed.join(", ")}`);
    return null;
  }
  return value;
}
function list(errors, obj, key, path) {
  const value = obj[key];
  if (value === undefined)
    return [];
  if (!Array.isArray(value)) {
    errors.add(path, `поле «${key}» должно быть массивом`);
    return [];
  }
  return value;
}
var ID = /^[a-z0-9][a-z0-9_-]*$/i;
function parseMap(raw) {
  const errors = new Errors;
  if (!isObj(raw))
    return { world: null, errors: ["map.json: ожидается JSON-объект"] };
  if (raw.version !== 1)
    errors.add("map.json", "поле «version» должно быть 1");
  const name = typeof raw.name === "string" ? raw.name : "Office";
  const stamps = isObj(raw.stamps) ? raw.stamps : (errors.add("map.json", "нет объекта «stamps» (штампы комнат)"), {});
  const plan = isObj(raw.plan) ? raw.plan : (errors.add("map.json", "нет объекта «plan» (план здания)"), {});
  const sources = [];
  const ids = new Set;
  const claimId = (id, path) => {
    if (!ID.test(id)) {
      errors.add(path, `id «${id}»: только латиница, цифры, «-» и «_»`);
      return false;
    }
    if (ids.has(id)) {
      errors.add(path, `id «${id}» уже занят другой комнатой`);
      return false;
    }
    ids.add(id);
    return true;
  };
  list(errors, plan, "rooms", "plan").forEach((entry, index) => {
    const path = `plan.rooms[${index}]`;
    if (!isObj(entry))
      return errors.add(path, "ожидается объект");
    const id = str(errors, entry, "id", path);
    const stampName = str(errors, entry, "stamp", path);
    const x = int(errors, entry, "x", path, { min: 0 });
    const y = int(errors, entry, "y", path, { min: 0 });
    if (id === null || stampName === null || x === null || y === null || !claimId(id, path))
      return;
    const stamp = stamps[stampName];
    if (!isObj(stamp))
      return errors.add(path, `нет штампа «${stampName}» в stamps`);
    const stampPath = `stamps.${stampName}`;
    const w = int(errors, stamp, "w", stampPath, { min: 3 });
    const h = int(errors, stamp, "h", stampPath, { min: 3 });
    const kind = oneOf(errors, stamp, "kind", stampPath, ROOM_KINDS, "other");
    const floor = oneOf(errors, stamp, "floor", stampPath, FLOORS, "wood");
    const wall = oneOf(errors, stamp, "wall", stampPath, WALLS, "plain");
    if (w === null || h === null || kind === null || floor === null || wall === null)
      return;
    const label = typeof entry.label === "string" ? entry.label : typeof stamp.label === "string" ? stamp.label : "";
    const roleOf = (v) => typeof v === "string" && v.trim() ? v.trim() : null;
    sources.push({
      id,
      path,
      kind,
      label,
      x,
      y,
      w,
      h,
      floor,
      wall,
      forRole: roleOf(entry.forRole) ?? roleOf(stamp.forRole),
      furniture: list(errors, stamp, "furniture", stampPath),
      spots: list(errors, stamp, "spots", stampPath),
      furniturePath: stampPath
    });
  });
  list(errors, plan, "corridors", "plan").forEach((entry, index) => {
    const path = `plan.corridors[${index}]`;
    if (!isObj(entry))
      return errors.add(path, "ожидается объект");
    const id = str(errors, entry, "id", path);
    const x = int(errors, entry, "x", path, { min: 0 });
    const y = int(errors, entry, "y", path, { min: 0 });
    const w = int(errors, entry, "w", path, { min: 3 });
    const h = int(errors, entry, "h", path, { min: 3 });
    const floor = oneOf(errors, entry, "floor", path, FLOORS, "concrete");
    const wall = oneOf(errors, entry, "wall", path, WALLS, "plain");
    if (id === null || x === null || y === null || w === null || h === null || floor === null || wall === null || !claimId(id, path))
      return;
    sources.push({
      id,
      path,
      kind: "corridor",
      label: typeof entry.label === "string" ? entry.label : "",
      x,
      y,
      w,
      h,
      floor,
      wall,
      forRole: null,
      furniture: list(errors, entry, "furniture", path),
      spots: list(errors, entry, "spots", path),
      furniturePath: path
    });
  });
  if (sources.length === 0) {
    errors.add("plan", "в плане нет ни одной комнаты");
    return { world: null, errors: errors.list };
  }
  const width = Math.max(...sources.map((room) => room.x + room.w));
  const height = Math.max(...sources.map((room) => room.y + room.h));
  if (width > 256 || height > 256) {
    errors.add("plan", `здание ${width}×${height} тайлов, предел 256×256`);
    return { world: null, errors: errors.list };
  }
  const size = width * height;
  const tiles = new Array(size).fill("void");
  const floors = new Array(size).fill(null);
  const roomAt = new Array(size).fill(null);
  const blocking = new Array(size).fill("none");
  const at = (x, y) => y * width + x;
  for (const room of sources) {
    for (let y = room.y;y < room.y + room.h; y += 1) {
      for (let x = room.x;x < room.x + room.w; x += 1) {
        const border = x === room.x || y === room.y || x === room.x + room.w - 1 || y === room.y + room.h - 1;
        const i = at(x, y);
        if (border) {
          if (tiles[i] === "floor") {
            errors.add(room.path, `стена комнаты «${room.id}» в (${x},${y}) заходит внутрь «${roomAt[i]}»`);
            continue;
          }
          if (tiles[i] === "void")
            roomAt[i] = room.id;
          tiles[i] = "wall";
        } else {
          if (tiles[i] !== "void") {
            errors.add(room.path, `комната «${room.id}» в (${x},${y}) пересекается с «${roomAt[i]}»`);
            continue;
          }
          tiles[i] = "floor";
          floors[i] = room.floor;
          roomAt[i] = room.id;
        }
      }
    }
  }
  const rooms = sources.map(({ id, kind, label, x, y, w, h, floor, wall }) => ({ id, kind, label, x, y, w, h, floor, wall }));
  const doors = [];
  list(errors, plan, "doors", "plan").forEach((entry, index) => {
    const path = `plan.doors[${index}]`;
    if (!isObj(entry))
      return errors.add(path, "ожидается объект");
    const x = int(errors, entry, "x", path, { min: 0 });
    const y = int(errors, entry, "y", path, { min: 0 });
    if (x === null || y === null)
      return;
    if (x >= width || y >= height || tiles[at(x, y)] !== "wall")
      return errors.add(path, `дверь (${x},${y}) не на стене`);
    const floorAt = (fx, fy) => fx >= 0 && fy >= 0 && fx < width && fy < height && tiles[at(fx, fy)] === "floor";
    const horizontal = floorAt(x, y - 1) && floorAt(x, y + 1);
    const vertical = floorAt(x - 1, y) && floorAt(x + 1, y);
    if (!horizontal && !vertical)
      return errors.add(path, `дверь (${x},${y}) никуда не ведёт: по обе стороны должен быть пол`);
    tiles[at(x, y)] = "door";
    const inner = horizontal ? roomAt[at(x, y - 1)] : roomAt[at(x - 1, y)];
    doors.push({ x, y, owner: entry.owner === true, orientation: horizontal ? "h" : "v", room: inner });
  });
  const furniture = [];
  const desks = [];
  const spots = [];
  const deskIds = new Set;
  for (const room of sources) {
    room.furniture.forEach((entry, index) => {
      const path = `${room.furniturePath}.furniture[${index}]`;
      if (!isObj(entry))
        return errors.add(path, "ожидается объект");
      if (!isFurnitureType(entry.type)) {
        return errors.add(path, `неизвестный тип мебели ${JSON.stringify(entry.type)}; есть: ${Object.keys(FURNITURE).join(", ")}`);
      }
      const type = entry.type;
      const spec = FURNITURE[type];
      const lx = int(errors, entry, "x", path, { min: 0 });
      const ly = int(errors, entry, "y", path, { min: 0 });
      if (lx === null || ly === null)
        return;
      let w = spec.w;
      let h = spec.h;
      const sizable = "sizable" in spec ? spec.sizable : undefined;
      if (entry.w !== undefined || entry.h !== undefined) {
        if (!sizable)
          return errors.add(path, `у «${type}» размер фиксированный (${spec.w}×${spec.h}), уберите w/h`);
        w = int(errors, entry, "w", path, { optional: true }) ?? w;
        h = int(errors, entry, "h", path, { optional: true }) ?? h;
        if (w < sizable.minW || w > sizable.maxW || h < sizable.minH || h > sizable.maxH) {
          return errors.add(path, `размер «${type}» ${w}×${h} вне пределов ${sizable.minW}–${sizable.maxW} × ${sizable.minH}–${sizable.maxH}`);
        }
      }
      const facings = "facings" in spec ? spec.facings : ["down"];
      const facing = oneOf(errors, entry, "facing", path, facings, facings[0]);
      if (facing === null)
        return;
      const x = room.x + lx;
      const y = room.y + ly;
      const fits = (inside) => {
        for (let ty = y;ty < y + h; ty += 1)
          for (let tx = x;tx < x + w; tx += 1)
            if (!inside(tx, ty))
              return false;
        return true;
      };
      if (spec.mount === "wall") {
        if (ly !== 0)
          return errors.add(path, `«${type}» висит на стене: y должен быть 0 (верхняя стена комнаты)`);
        if (!fits((tx, ty) => tx > room.x && tx < room.x + room.w - 1 && tiles[at(tx, ty)] === "wall")) {
          return errors.add(path, `«${type}» в (${lx},${ly}) не помещается на верхней стене «${room.id}»`);
        }
      } else if (!fits((tx, ty) => tx < width && ty < height && tiles[at(tx, ty)] === "floor" && roomAt[at(tx, ty)] === room.id)) {
        return errors.add(path, `«${type}» в (${lx},${ly}) размером ${w}×${h} выходит за пол комнаты «${room.id}»`);
      }
      let id;
      if ("needsId" in spec && spec.needsId) {
        const localId = str(errors, entry, "id", path);
        if (localId === null)
          return;
        id = `${room.id}.${localId}`;
        if (deskIds.has(id))
          return errors.add(path, `стол «${id}» уже есть`);
      }
      if (spec.mount === "floor" && spec.blocking !== "none") {
        let clash = null;
        fits((tx, ty) => {
          if (blocking[at(tx, ty)] !== "none")
            clash = `(${tx - room.x},${ty - room.y})`;
          return true;
        });
        if (clash)
          return errors.add(path, `«${type}» в ${clash} стоит на другой мебели`);
      }
      let seat = null;
      if (type === "desk") {
        seat = { x, y: facing === "up" ? y + 1 : y - 1 };
        const si = at(seat.x, seat.y);
        if (seat.y < 0 || seat.y >= height || tiles[si] !== "floor" || roomAt[si] !== room.id || blocking[si] !== "none") {
          return errors.add(path, `у стола «${id}» нет места для стула в (${seat.x - room.x},${seat.y - room.y})`);
        }
      }
      if (spec.mount === "floor" && spec.blocking !== "none") {
        fits((tx, ty) => {
          blocking[at(tx, ty)] = spec.blocking;
          return true;
        });
      }
      const placed = { type, x, y, w, h, facing, room: room.id };
      if (id)
        placed.id = id;
      if (typeof entry.variant === "string")
        placed.variant = entry.variant;
      if (type === "window") {
        if (entry.view !== undefined && entry.view !== "outside" && entry.view !== "inside")
          return errors.add(path, `окно: view — "outside" (наружу) или "inside" (в соседнюю комнату)`);
        const behind = (tx) => y - 1 < 0 ? "void" : tiles[at(tx, y - 1)];
        const outsideNow = Array.from({ length: w }, (_, i) => behind(x + i)).every((k) => k === "void");
        placed.view = entry.view ?? (outsideNow ? "outside" : "inside");
      }
      furniture.push(placed);
      if (type === "desk" && id && seat) {
        deskIds.add(id);
        const role = typeof entry.role === "string" && entry.role.trim() ? entry.role.trim() : room.forRole;
        desks.push({ id, room: room.id, roomKind: room.kind, role, facing, x, y, seat });
      }
      if (type === "sofa") {
        for (let tx = x;tx < x + w; tx += 1)
          spots.push({ kind: "sofa", x: tx, y, room: room.id, facing: "down" });
      }
    });
  }
  for (const desk of desks) {
    if (blocking[at(desk.seat.x, desk.seat.y)] !== "none")
      errors.add(`стол «${desk.id}»`, "на месте стула стоит мебель");
  }
  const readSpot = (entry, path, offsetX, offsetY, room) => {
    if (!isObj(entry))
      return errors.add(path, "ожидается объект");
    const kind = oneOf(errors, entry, "kind", path, SPOT_KINDS.filter((k) => k !== "sofa"));
    const lx = int(errors, entry, "x", path, { min: 0 });
    const ly = int(errors, entry, "y", path, { min: 0 });
    const facing = oneOf(errors, entry, "facing", path, ["up", "down", "left", "right"], "down");
    if (kind === null || lx === null || ly === null || facing === null)
      return;
    const x = offsetX + lx;
    const y = offsetY + ly;
    const i = at(x, y);
    if (x >= width || y >= height || tiles[i] !== "floor" || blocking[i] !== "none") {
      return errors.add(path, `место «${kind}» в (${lx},${ly}) не на свободном полу`);
    }
    spots.push({ kind, x, y, room: room ?? roomAt[i], facing });
  };
  for (const room of sources)
    room.spots.forEach((entry, index) => readSpot(entry, `${room.furniturePath}.spots[${index}]`, room.x, room.y, room.id));
  list(errors, plan, "spots", "plan").forEach((entry, index) => readSpot(entry, `plan.spots[${index}]`, 0, 0, null));
  if (!rooms.some((room) => room.kind === "owner"))
    errors.add("plan", 'нет кабинета овнера (комната с kind "owner")');
  if (!doors.some((door) => door.owner))
    errors.add("plan.doors", 'нет двери кабинета овнера ("owner": true)');
  if (!spots.some((spot) => spot.kind === "owner-wait"))
    errors.add("plan.spots", "нет ни одного места «owner-wait» у двери овнера");
  if (!spots.some((spot) => spot.kind === "sofa" || spot.kind === "kitchen"))
    errors.add("map.json", "нет ни дивана, ни мест «kitchen»: отдыхать негде");
  if (desks.length === 0)
    errors.add("map.json", "нет ни одного стола (desk)");
  const world = { name, width, height, tiles, floors, roomAt, blocking, rooms, doors, furniture, desks, spots };
  if (errors.list.length === 0) {
    const start = spots.find((spot) => spot.kind === "owner-wait");
    const reach = reachable(world, start);
    for (const desk of desks)
      if (!reach.has(at(desk.seat.x, desk.seat.y)))
        errors.add(`стол «${desk.id}»`, "до стула не дойти от двери овнера (нет двери или проход загорожен)");
    for (const spot of spots)
      if (!reach.has(at(spot.x, spot.y)))
        errors.add(`место «${spot.kind}» (${spot.x},${spot.y})`, "не дойти от двери овнера");
  }
  return errors.list.length ? { world: null, errors: errors.list } : { world, errors: [] };
}
function walkable(world, x, y, goal = false) {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height)
    return false;
  const i = y * world.width + x;
  const tile = world.tiles[i];
  if (tile !== "floor" && tile !== "door")
    return false;
  const block = world.blocking[i];
  return block === "none" || block === "seat" && goal;
}
function reachable(world, from) {
  const seen = new Set([from.y * world.width + from.x]);
  const queue = [[from.x, from.y]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      const i = ny * world.width + nx;
      if (seen.has(i))
        continue;
      if (walkable(world, nx, ny)) {
        seen.add(i);
        queue.push([nx, ny]);
      } else if (walkable(world, nx, ny, true)) {
        seen.add(i);
      }
    }
  }
  return seen;
}
var STEPS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0]
];

// @plugin/engine/path.ts
function findPath(world, from, to) {
  if (from.x === to.x && from.y === to.y)
    return [];
  if (!walkable(world, to.x, to.y, true))
    return null;
  const width = world.width;
  const goal = to.y * width + to.x;
  const start = from.y * width + from.x;
  const prev = new Int32Array(width * world.height).fill(-1);
  prev[start] = start;
  const queue = new Int32Array(width * world.height);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  while (head < tail) {
    const current = queue[head++];
    if (current === goal)
      break;
    const cx = current % width;
    const cy = (current - cx) / width;
    for (const [dx, dy] of STEPS) {
      const nx = cx + dx;
      const ny = cy + dy;
      const next = ny * width + nx;
      if (nx < 0 || ny < 0 || nx >= width || ny >= world.height || prev[next] !== -1)
        continue;
      if (!walkable(world, nx, ny, next === goal))
        continue;
      prev[next] = current;
      queue[tail++] = next;
    }
  }
  if (prev[goal] === -1)
    return null;
  const path = [];
  for (let at = goal;at !== start; at = prev[at])
    path.push({ x: at % width, y: Math.floor(at / width) });
  return path.reverse();
}
function nearestFree(world, near, taken) {
  const width = world.width;
  const seen = new Uint8Array(width * world.height);
  const queue = [near];
  seen[near.y * width + near.x] = 1;
  while (queue.length) {
    const point = queue.shift();
    if (walkable(world, point.x, point.y) && !taken.has(`${point.x},${point.y}`))
      return point;
    for (const [dx, dy] of STEPS) {
      const nx = point.x + dx;
      const ny = point.y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= world.height || seen[ny * width + nx])
        continue;
      seen[ny * width + nx] = 1;
      if (walkable(world, nx, ny))
        queue.push({ x: nx, y: ny });
    }
  }
  return null;
}

// @plugin/engine/actors.ts
var MOVING = new Set(["phone", "rock", "feet", "water", "ball", "read"]);
var WALK_SPEED = 0.5;
function facingOf(from, to) {
  if (to.x > from.x)
    return "right";
  if (to.x < from.x)
    return "left";
  return to.y < from.y ? "up" : "down";
}

class Cast {
  actors = new Map;
  ticks = 0;
  sync(world, targets, options = {}) {
    let changed = false;
    for (const key of [...this.actors.keys()]) {
      if (!targets.has(key)) {
        this.actors.delete(key);
        changed = true;
      }
    }
    for (const [key, target] of targets) {
      const actor = this.actors.get(key);
      if (!actor) {
        const from = options.snap ? null : options.spawn?.(key) ?? null;
        const path = from ? findPath(world, from, target) : null;
        if (from && path && path.length) {
          this.actors.set(key, { key, x: from.x, y: from.y, progress: 0, path, facing: target.facing, target, walked: 0 });
        } else {
          this.actors.set(key, { key, x: target.x, y: target.y, progress: 0, path: [], facing: target.facing, target, walked: 0 });
        }
        changed = true;
        continue;
      }
      if (options.snap) {
        if (actor.x !== target.x || actor.y !== target.y || actor.path.length || actor.target !== target)
          changed = true;
        Object.assign(actor, { x: target.x, y: target.y, progress: 0, path: [], facing: target.facing, target });
        continue;
      }
      const same = actor.target.x === target.x && actor.target.y === target.y;
      if (same) {
        if (actor.target.pose !== target.pose || actor.target.bubble !== target.bubble || actor.target.facing !== target.facing)
          changed = true;
        if (!!actor.target.reading !== !!target.reading || !!actor.target.still !== !!target.still)
          changed = true;
        actor.target = target;
        if (actor.path.length === 0)
          actor.facing = target.facing;
        continue;
      }
      actor.target = target;
      changed = true;
      const from = actor.path.length && actor.progress > 0 ? actor.path[0] : { x: actor.x, y: actor.y };
      const rest = findPath(world, from, target);
      if (rest === null) {
        actor.x = target.x;
        actor.y = target.y;
        actor.path = [];
        actor.progress = 0;
        actor.facing = target.facing;
        continue;
      }
      actor.path = actor.path.length && actor.progress > 0 ? [actor.path[0], ...rest] : rest;
      if (actor.path.length === 0)
        actor.facing = target.facing;
    }
    return changed;
  }
  tick() {
    this.ticks += 1;
    let changed = false;
    for (const actor of this.actors.values()) {
      if (actor.path.length === 0)
        continue;
      changed = true;
      let budget = WALK_SPEED;
      while (budget > 0 && actor.path.length) {
        const next = actor.path[0];
        actor.facing = facingOf(actor, next);
        const step = Math.min(budget, 1 - actor.progress);
        actor.progress += step;
        actor.walked += step;
        budget -= step;
        if (actor.progress >= 1 - 0.000000001) {
          actor.x = next.x;
          actor.y = next.y;
          actor.progress = 0;
          actor.path.shift();
        }
      }
      if (actor.path.length === 0)
        actor.facing = actor.target.facing;
    }
    if (this.ticks % 3 === 0 && this.someone((a) => a.path.length === 0 && a.target.pose === "type" && !a.target.still))
      changed = true;
    if (this.ticks % 6 === 0 && this.someone((a) => a.path.length === 0 && a.target.bubble !== null))
      changed = true;
    if (this.ticks % 3 === 0 && this.someone((a) => a.path.length === 0 && MOVING.has(a.target.pose)))
      changed = true;
    return changed;
  }
  someone(test) {
    for (const actor of this.actors.values())
      if (test(actor))
        return true;
    return false;
  }
  animating() {
    return this.someone((actor) => actor.path.length > 0 || actor.target.pose === "type" && !actor.target.still || actor.target.bubble !== null || MOVING.has(actor.target.pose));
  }
  walking() {
    let count = 0;
    for (const actor of this.actors.values())
      if (actor.path.length)
        count += 1;
    return count;
  }
  views() {
    return [...this.actors.values()].map((actor) => {
      const next = actor.path[0];
      const x = next ? actor.x + (next.x - actor.x) * actor.progress : actor.x;
      const y = next ? actor.y + (next.y - actor.y) * actor.progress : actor.y;
      return {
        key: actor.key,
        x,
        y,
        facing: actor.facing,
        walking: actor.path.length > 0,
        walkFrame: Math.floor(actor.walked * 2) % 4,
        target: actor.target
      };
    });
  }
  typingFrame() {
    return Math.floor(this.ticks / 3) % 2;
  }
  restFrame() {
    return Math.floor(this.ticks / 3) % 4;
  }
  bobFrame() {
    return Math.floor(this.ticks / 6) % 2;
  }
}

// @plugin/engine/reading.ts
var READ_MS = 3000;
function mailPoint(actor, seat, entrance, kind) {
  if (kind !== "outside") {
    if (actor)
      return { x: actor.x * 16 + 8, y: actor.y * 16 };
    if (seat)
      return { x: seat.x * 16 + 16, y: seat.y * 16 };
  }
  return entrance ? { x: entrance.x * 16 + 8, y: entrance.y * 16 + 8 } : { x: 0, y: 0 };
}
function ownerPoint(world) {
  const desk = world.furniture.find((f) => f.type === "ceo-desk");
  if (desk)
    return { x: (desk.x + 1.5) * 16, y: (desk.y + 1) * 16 };
  const door = world.doors.find((d) => d.owner);
  if (door)
    return { x: door.x * 16 + 8, y: door.y * 16 + 8 };
  const room = world.rooms.find((r) => r.kind === "owner");
  return room ? { x: (room.x + room.w / 2) * 16, y: (room.y + room.h / 2) * 16 } : null;
}

class Reading {
  until = new Map;
  start(key, now) {
    this.until.set(key, now + READ_MS);
  }
  isReading(key, now) {
    const t = this.until.get(key);
    return t !== undefined && now < t;
  }
  nextAt(_now) {
    let at = Infinity;
    for (const t of this.until.values())
      at = Math.min(at, t);
    return at;
  }
  apply(targets, actors, now) {
    const out = new Map(targets);
    for (const [k, t] of [...this.until])
      if (t <= now)
        this.until.delete(k);
    for (const [key, t] of targets) {
      if (!this.isReading(key, now))
        continue;
      const a = actors.get(key);
      if (!a)
        continue;
      const seated = !a.walking && a.target.pose === "type" && a.x === t.x && a.y === t.y;
      if (seated || !a.walking && a.x === t.x && a.y === t.y && t.pose === "sofa")
        out.set(key, { ...t, reading: true });
      else
        out.set(key, { ...t, x: Math.round(a.x), y: Math.round(a.y), facing: "down", pose: "read", reading: true, doing: "читает письмо" });
    }
    return out;
  }
}

// @plugin/engine/fx.ts
var ENVELOPE_BASE_MS = 1200;
var ENVELOPE_PER_PX_MS = 3;
var ENVELOPE_MAX_MS = 3500;
var LINE_FADE_MS = 800;
var MAX_LINES = 10;
var INTERN_FADE_MS = 700;
var PALE_ALPHA = 0.4;
var TAKEN_MAX = 2000;
function envelopeBadge(env) {
  const n = Math.min(99, Math.max(1, Math.floor(env.count)));
  if (env.overflow)
    return `+${n}`;
  return n > 1 ? String(n) : null;
}
function envelopeDuration(from, to) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  return Math.min(ENVELOPE_MAX_MS, ENVELOPE_BASE_MS + distance * ENVELOPE_PER_PX_MS);
}
function envelopeAt(env, fromNow, to, now) {
  const from = env.fromPt ?? fromNow;
  const t = (now - env.start) / env.duration;
  if (t < 0 || t >= 1)
    return null;
  const lift = Math.sin(Math.PI * t) * Math.min(40, 8 + Math.hypot(to.x - from.x, to.y - from.y) / 8);
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t - lift };
}
function linkAlpha(link, now) {
  if (link.inFlight > 0)
    return 1;
  const age = now - link.until;
  if (age < 0)
    return 1;
  return Math.max(0, 1 - age / LINE_FADE_MS);
}
var linkKey = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;

class Effects {
  envelopes = [];
  links = new Map;
  interns = new Map;
  internsSeen = false;
  taken = new Set;
  addMail(letter, from, to, fromPt, toPt, now, opts = {}) {
    if (from === to || this.taken.has(letter.id))
      return;
    this.taken.add(letter.id);
    if (this.taken.size > TAKEN_MAX)
      this.taken.delete(this.taken.values().next().value);
    const flying = (e) => now - e.start < e.duration;
    const onPair = this.envelopes.find((e) => flying(e) && e.from === from && e.to === to);
    if (onPair) {
      onPair.count += 1;
      return;
    }
    const duration = envelopeDuration(fromPt, toPt);
    const key = linkKey(from, to);
    if (opts.line !== false) {
      const lit = this.links.get(key);
      if (lit && linkAlpha(lit, now) > 0)
        Object.assign(lit, { type: letter.type, inFlight: lit.inFlight + 1, entryId: letter.id });
      else if (this.liveLinks(now) < MAX_LINES)
        this.links.set(key, { key, a: from, b: to, type: letter.type, inFlight: 1, until: -Infinity, entryId: letter.id });
      else {
        const newest = this.envelopes.filter(flying).sort((x, y) => y.start - x.start)[0];
        if (newest) {
          newest.count += 1;
          return;
        }
        this.envelopes.push({ id: letter.id, type: letter.type, from, to, start: now, duration, fromPt, count: 1, overflow: true });
        return;
      }
    }
    this.envelopes.push({ id: letter.id, type: letter.type, from, to, start: now, duration, fromPt, count: 1, link: this.links.has(key) && opts.line !== false ? key : undefined, reads: opts.reads !== false });
  }
  liveLinks(now) {
    let n = 0;
    for (const link of this.links.values())
      if (linkAlpha(link, now) > 0)
        n += 1;
    return n;
  }
  visibleLinks(now, placed) {
    return [...this.links.values()].filter((link) => linkAlpha(link, now) > 0 && placed(link.a) && placed(link.b));
  }
  syncInterns(current, now) {
    for (const [id, info] of current) {
      const mark = this.interns.get(id);
      if (!mark || mark.gone !== null)
        this.interns.set(id, { born: this.internsSeen ? now : null, gone: null, ...info });
      else
        Object.assign(mark, info);
    }
    for (const [id, mark] of this.interns)
      if (!current.has(id) && mark.gone === null)
        mark.gone = now;
    this.internsSeen = true;
  }
  internLook(id, now) {
    const mark = this.interns.get(id);
    if (!mark)
      return null;
    const base = mark.live ? 1 : PALE_ALPHA;
    if (mark.gone !== null) {
      const t = (now - mark.gone) / INTERN_FADE_MS;
      return t >= 1 ? null : { alpha: base * (1 - t), dy: 0, key: mark.key, color: mark.color, live: mark.live };
    }
    if (mark.born !== null && now - mark.born < INTERN_FADE_MS) {
      const t = Math.max(0, (now - mark.born) / INTERN_FADE_MS);
      return { alpha: base * t, dy: -Math.round((1 - t) * 8), key: mark.key, color: mark.color, live: mark.live };
    }
    return { alpha: base, dy: 0, key: mark.key, color: mark.color, live: mark.live };
  }
  internsOf(key) {
    const out = [];
    for (const [id, mark] of this.interns)
      if (mark.key === key)
        out.push(id);
    const rank = (id) => {
      const mark = this.interns.get(id);
      return mark.gone !== null ? 2 : mark.live ? 0 : 1;
    };
    return out.sort((a, b) => rank(a) - rank(b));
  }
  landed(now) {
    const out = this.envelopes.filter((e) => now - e.start >= e.duration && !this.delivered.has(e.id));
    for (const e of out) {
      this.delivered.add(e.id);
      const link = e.link ? this.links.get(e.link) : undefined;
      if (link) {
        link.inFlight = Math.max(0, link.inFlight - 1);
        link.until = Math.max(link.until, now + (e.reads === false ? 0 : READ_MS));
      }
    }
    return out;
  }
  delivered = new Set;
  prune(now) {
    for (const e of this.envelopes)
      if (now - e.start >= e.duration && !this.delivered.has(e.id))
        return this.pruneRest(now);
    for (const e of this.envelopes)
      if (now - e.start >= e.duration)
        this.delivered.delete(e.id);
    const before = this.envelopes.length;
    this.envelopes = this.envelopes.filter((e) => now - e.start < e.duration);
    return this.pruneRest(now) || this.envelopes.length !== before;
  }
  pruneRest(now) {
    let dropped = false;
    for (const [key, link] of this.links) {
      if (linkAlpha(link, now) > 0)
        continue;
      this.links.delete(key);
      dropped = true;
    }
    for (const [id, mark] of this.interns) {
      if (mark.gone === null || now - mark.gone < INTERN_FADE_MS)
        continue;
      this.interns.delete(id);
      dropped = true;
    }
    return dropped;
  }
  tick(now) {
    const moving = this.animating(now);
    const landed = this.landed(now);
    const dropped = this.prune(now);
    const readers = landed.flatMap((e) => e.to.startsWith("bot:") ? [e.to.slice("bot:".length)] : []);
    return { readers, changed: moving || landed.length > 0 || dropped };
  }
  animating(now) {
    if (this.envelopes.some((e) => now - e.start < e.duration || !this.delivered.has(e.id)))
      return true;
    for (const link of this.links.values())
      if (linkAlpha(link, now) > 0)
        return true;
    for (const mark of this.interns.values()) {
      if (mark.gone !== null && now - mark.gone < INTERN_FADE_MS)
        return true;
      if (mark.born !== null && now - mark.born < INTERN_FADE_MS)
        return true;
    }
    return false;
  }
}

// @plugin/engine/mailfeed.ts
var SEEN_MAX = 2000;

class MailFeed {
  seen = new Set;
  primed = false;
  take(entries) {
    const out = [];
    for (const entry of [...entries].reverse()) {
      if (this.seen.has(entry.id))
        continue;
      this.seen.add(entry.id);
      if (this.primed && entry.live)
        out.push(entry);
    }
    this.primed = true;
    while (this.seen.size > SEEN_MAX)
      this.seen.delete(this.seen.values().next().value);
    return out;
  }
}

// @plugin/engine/mailstep.ts
function advanceMail(fx, reading, now, hooks) {
  const step = fx.tick(now);
  for (const key of step.readers) {
    reading.start(key, now);
    hooks.read?.(key);
  }
  const replanned = step.readers.length > 0 || now >= reading.nextAt(now) ? hooks.replan() : false;
  return step.changed || replanned;
}

// @plugin/engine/camera.ts
var MIN_ZOOM = 1;
var MAX_ZOOM = 12;
var MARGIN = 24;
function clampZoom(zoom) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom)));
}
function clampCamera(camera, view, world) {
  const zoom = clampZoom(camera.zoom);
  const axis = (center, viewSize, worldSize) => {
    const half = viewSize / zoom / 2;
    const span = worldSize + MARGIN * 2;
    if (half * 2 >= span)
      return worldSize / 2;
    return Math.max(half - MARGIN, Math.min(worldSize + MARGIN - half, center));
  };
  return { zoom, x: axis(camera.x, view.width, world.width), y: axis(camera.y, view.height, world.height) };
}
function fitCamera(view, world) {
  const zoom = clampZoom(Math.floor(Math.min(view.width / (world.width + MARGIN * 2), view.height / (world.height + MARGIN * 2))));
  return clampCamera({ x: world.width / 2, y: world.height / 2, zoom }, view, world);
}
function panBy(camera, dx, dy, view, world) {
  return clampCamera({ ...camera, x: camera.x - dx / camera.zoom, y: camera.y - dy / camera.zoom }, view, world);
}
function origin(camera, view) {
  return {
    x: Math.round(view.width / 2 - camera.x * camera.zoom),
    y: Math.round(view.height / 2 - camera.y * camera.zoom)
  };
}
function screenToWorld(camera, view, sx, sy) {
  const o = origin(camera, view);
  return { x: (sx - o.x) / camera.zoom, y: (sy - o.y) / camera.zoom };
}
function zoomAt(camera, zoom, sx, sy, view, world, anchor) {
  const next = clampZoom(zoom);
  if (next === camera.zoom)
    return clampCamera(camera, view, world);
  const point = anchor ?? screenToWorld(camera, view, sx, sy);
  return clampCamera({ zoom: next, x: point.x - (sx - view.width / 2) / next, y: point.y - (sy - view.height / 2) / next }, view, world);
}
function visibleRect(camera, view) {
  const o = origin(camera, view);
  return { x: -o.x / camera.zoom, y: -o.y / camera.zoom, w: view.width / camera.zoom, h: view.height / camera.zoom };
}

class ZoomAccumulator {
  threshold;
  sum = 0;
  constructor(threshold = 60) {
    this.threshold = threshold;
  }
  push(deltaY) {
    this.sum += deltaY;
    if (this.sum <= -this.threshold) {
      this.sum = 0;
      return 1;
    }
    if (this.sum >= this.threshold) {
      this.sum = 0;
      return -1;
    }
    return 0;
  }
  reset() {
    this.sum = 0;
  }
}

// @plugin/engine/follow.ts
var FOLLOW_EASE = 0.2;

class Follow {
  on = false;
  target = null;
  toggle() {
    this.on = !this.on;
    if (!this.on)
      this.target = null;
    return this.on;
  }
  interrupt() {
    const was = this.on;
    this.on = false;
    this.target = null;
    return was;
  }
  event(point) {
    if (this.on)
      this.target = point;
  }
  moving() {
    return this.on && this.target !== null;
  }
  step(camera, view, world) {
    if (!this.on || !this.target)
      return null;
    const goal = clampCamera({ ...camera, x: this.target.x, y: this.target.y }, view, world);
    const dx = goal.x - camera.x;
    const dy = goal.y - camera.y;
    if (Math.abs(dx) * camera.zoom < 1 && Math.abs(dy) * camera.zoom < 1) {
      this.target = null;
      return goal.x === camera.x && goal.y === camera.y ? null : goal;
    }
    return { ...camera, x: camera.x + dx * FOLLOW_EASE, y: camera.y + dy * FOLLOW_EASE };
  }
}

// @plugin/engine/locations.ts
function bubbleGlyph(bubble) {
  return bubble === "needs" ? "?" : "!";
}
var STATUS_PLACE = {
  working: { places: ["desk", "standby"], bubble: null, label: "работает" },
  blocked: { places: ["owner-wait"], bubble: "blocked", label: "ждёт разрешения овнера" },
  waiting: { places: ["owner-wait"], bubble: "waiting", label: "ждёт ответа овнера" },
  done: { places: ["sofa", "kitchen", "standby"], bubble: null, label: "закончил" },
  idle: { places: ["kitchen", "sofa", "standby"], bubble: null, label: "нет активных чатов" }
};
var NEEDS_YOU_PLACE = { places: ["owner-wait"], bubble: "needs", label: "ждёт овнера: items в Needs you" };
function ruleFor(state, signals = {}) {
  const base = STATUS_PLACE[state] ?? STATUS_PLACE.idle;
  if (state === "working" || state === "blocked" || state === "waiting")
    return base;
  const failed = signals.failed === true;
  const label = failed ? `${base.label} · последний ход с ошибкой` : base.label;
  if ((signals.needsYou ?? 0) > 0) {
    return { places: NEEDS_YOU_PLACE.places, bubble: failed ? "failed" : "needs", label: failed ? `${NEEDS_YOU_PLACE.label} · последний ход с ошибкой` : NEEDS_YOU_PLACE.label };
  }
  return failed ? { ...base, bubble: "failed", label } : base;
}
var POSE = { desk: "type", "owner-wait": "wait", sofa: "sofa", kitchen: "stand", standby: "stand", entrance: "stand" };
function planTargets(world, bots, previous = new Map) {
  const out = new Map;
  const takenSlots = new Set;
  const takenTiles = new Set;
  const spotsOf = (kind) => world.spots.filter((spot) => spot.kind === kind);
  const sorted = [...bots].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const want = (bot) => ruleFor(bot.state, bot).places.filter((place) => place !== "desk" || bot.desk !== null);
  const commit = (bot, target) => {
    out.set(bot.key, target);
    takenSlots.add(target.slot);
    takenTiles.add(`${target.x},${target.y}`);
  };
  const deskTarget = (bot) => {
    const desk = bot.desk;
    return {
      place: "desk",
      x: desk.seat.x,
      y: desk.seat.y,
      facing: desk.facing,
      pose: "type",
      bubble: ruleFor(bot.state, bot).bubble,
      slot: `desk:${desk.id}`
    };
  };
  const spotTarget = (bot, place, spot, index) => ({
    place,
    x: spot.x,
    y: spot.y,
    facing: spot.facing,
    pose: POSE[place],
    bubble: ruleFor(bot.state, bot).bubble,
    slot: `${place}:${index}`
  });
  const pending = [];
  for (const bot of sorted) {
    const places = want(bot);
    if (places[0] === "desk") {
      commit(bot, deskTarget(bot));
      continue;
    }
    const before = previous.get(bot.key);
    if (before && before.place === places[0] && !takenSlots.has(before.slot) && !takenTiles.has(`${before.x},${before.y}`)) {
      commit(bot, { ...before, bubble: ruleFor(bot.state, bot).bubble });
      continue;
    }
    pending.push(bot);
  }
  for (const bot of pending) {
    let placed = false;
    for (const place of want(bot)) {
      if (place === "desk")
        continue;
      const spots = spotsOf(place);
      const index = spots.findIndex((spot, i) => !takenSlots.has(`${place}:${i}`) && !takenTiles.has(`${spot.x},${spot.y}`));
      if (index >= 0) {
        commit(bot, spotTarget(bot, place, spots[index], index));
        placed = true;
        break;
      }
    }
    if (placed)
      continue;
    const place = want(bot).find((p) => p !== "desk" && spotsOf(p).length > 0);
    const anchor = place ? spotsOf(place)[0] : world.spots[0];
    const free = anchor ? nearestFree(world, anchor, takenTiles) : null;
    if (free) {
      commit(bot, {
        place: place ?? "standby",
        x: free.x,
        y: free.y,
        facing: place === "owner-wait" ? "up" : "down",
        pose: place === "owner-wait" ? "wait" : "stand",
        bubble: ruleFor(bot.state, bot).bubble,
        slot: `overflow:${bot.key}`
      });
    }
  }
  return out;
}
var PAPER_MINUTES = 4;
var MAX_SHEETS = 12;
function paperSheets(since, now) {
  if (since === null)
    return 0;
  return Math.min(MAX_SHEETS, 1 + Math.floor(Math.max(0, now - since) / (PAPER_MINUTES * 60000)));
}
function noticeCounts(bots) {
  return {
    waiting: bots.filter((bot) => ruleFor(bot.state, bot).places[0] === "owner-wait").length,
    working: bots.filter((bot) => bot.state === "working").length
  };
}

// @plugin/engine/scheduler.ts
var TICK_MS = 83;

class Scheduler {
  clock;
  draw;
  step;
  animating;
  prepare;
  framePending = false;
  timer = null;
  renders = 0;
  ticks = 0;
  constructor(clock, draw, step, animating, prepare = () => {}) {
    this.clock = clock;
    this.draw = draw;
    this.step = step;
    this.animating = animating;
    this.prepare = prepare;
  }
  invalidate() {
    if (this.framePending)
      return;
    this.framePending = true;
    this.clock.requestFrame(() => {
      this.prepare();
      this.framePending = false;
      this.renders += 1;
      this.draw();
    });
  }
  wake() {
    if (this.timer !== null || !this.animating())
      return;
    this.timer = this.clock.setInterval(() => this.tick(), TICK_MS);
  }
  get running() {
    return this.timer !== null;
  }
  tick() {
    this.ticks += 1;
    if (this.step())
      this.invalidate();
    if (!this.animating())
      this.stop();
  }
  stop() {
    if (this.timer === null)
      return;
    this.clock.clearInterval(this.timer);
    this.timer = null;
  }
}
var CHUNK_TILES = 16;
function visibleChunks(rect, world, tile) {
  const size = CHUNK_TILES * tile;
  const maxX = Math.ceil(world.width / CHUNK_TILES) - 1;
  const maxY = Math.ceil(world.height / CHUNK_TILES) - 1;
  const x0 = Math.max(0, Math.floor(rect.x / size));
  const y0 = Math.max(0, Math.floor(rect.y / size));
  const x1 = Math.min(maxX, Math.floor((rect.x + rect.w - 0.000001) / size));
  const y1 = Math.min(maxY, Math.floor((rect.y + rect.h - 0.000001) / size));
  const out = [];
  for (let cy = y0;cy <= y1; cy += 1)
    for (let cx = x0;cx <= x1; cx += 1)
      out.push({ cx, cy });
  return out;
}
function intersects(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

// @plugin/engine/seating.ts
var PINS_KEY = "pins";
var BOT_SEATS_KEY = "botSeats";
var emptyPins = () => ({ bots: {}, workers: {} });
function parseDeskMap(raw) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return {};
  const out = {};
  for (const [k, v] of Object.entries(raw))
    if (typeof v === "string" && v)
      out[k] = v;
  return out;
}
function parsePins(raw) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return emptyPins();
  const r = raw;
  return { bots: parseDeskMap(r.bots), workers: parseDeskMap(r.workers) };
}
function serializePins(pins) {
  return { v: 1, bots: { ...pins.bots }, workers: { ...pins.workers } };
}
function isBotPlace(desk) {
  return desk.roomKind === "clevel" || desk.roomKind === "specialists";
}
function placesLabel(room, places, close) {
  const names = places.filter((p) => p.name).map((p) => `${p.name}${p.pinned ? " \uD83D\uDCCC" : ""}`);
  if (room.kind !== "specialists") {
    if (!close)
      return names[0] ?? null;
    return names.length ? `${room.label} · ${names[0]}` : `${room.label} · свободен`;
  }
  if (!close)
    return names.length ? names.join(", ") : null;
  return names.length ? `${room.label} · ${names.join(", ")}` : `${room.label} · свободно мест: ${places.length}`;
}
var sameRole = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
var fitsRole = (desk, role) => !desk.role || sameRole(desk.role, role);
function assignBotSeats(keys, desks, pins, memory, random = Math.random, roles = {}) {
  const byId = new Map(desks.map((desk) => [desk.id, desk]));
  const sorted = [...new Set(keys)].sort();
  const taken = new Set;
  const seats = new Map;
  const take = (key, desk) => {
    if (!desk || taken.has(desk.id))
      return false;
    taken.add(desk.id);
    seats.set(key, desk);
    return true;
  };
  for (const key of sorted)
    take(key, byId.get(pins[key] ?? ""));
  for (const key of sorted) {
    if (seats.has(key) || !roles[key])
      continue;
    take(key, desks.find((desk) => sameRole(desk.role, roles[key]) && !taken.has(desk.id)));
  }
  for (const key of sorted) {
    if (seats.has(key))
      continue;
    const before = byId.get(memory[key] ?? "");
    if (before && isBotPlace(before) && fitsRole(before, roles[key]))
      take(key, before);
  }
  const offices = desks.filter((desk) => desk.roomKind === "clevel");
  const benches = desks.filter((desk) => desk.roomKind === "specialists");
  for (const key of sorted) {
    if (seats.has(key))
      continue;
    const open = (desk) => !taken.has(desk.id) && fitsRole(desk, roles[key]);
    const freeOffices = offices.filter(open);
    const free = freeOffices.length ? freeOffices : benches.filter(open);
    if (free.length) {
      const i = Math.min(free.length - 1, Math.max(0, Math.floor(random() * free.length)));
      take(key, free[i]);
      continue;
    }
    if (!take(key, desks.find((desk) => desk.roomKind === "team" && !taken.has(desk.id))))
      seats.set(key, null);
  }
  const next = {};
  const held = new Set;
  for (const [key, desk] of seats) {
    if (desk && isBotPlace(desk)) {
      next[key] = desk.id;
      held.add(desk.id);
    }
  }
  for (const [key, id] of Object.entries(memory))
    if (!seats.has(key) && !held.has(id) && byId.has(id))
      next[key] = id;
  return { seats, memory: next };
}
function occupantOf(deskId, seats, except) {
  for (const [who, id] of seats)
    if (id === deskId && who !== except)
      return who;
  return null;
}
function pin(pins, kind, who, deskId) {
  const next = { bots: { ...pins.bots }, workers: { ...pins.workers } };
  for (const [other, id] of Object.entries(next[kind]))
    if (id === deskId && other !== who)
      delete next[kind][other];
  next[kind][who] = deskId;
  return next;
}
function swap(pins, kind, who, deskId, occupant, from) {
  let next = pin(pins, kind, who, deskId);
  if (from && from !== deskId)
    next = pin(next, kind, occupant, from);
  else
    delete next[kind][occupant];
  return next;
}
function unpin(pins, kind, who) {
  const next = { bots: { ...pins.bots }, workers: { ...pins.workers } };
  delete next[kind][who];
  return next;
}

// @plugin/engine/animals.ts
var ANIMAL_FORMAT = 1;
var PLACES = ["anywhere", "sofa", "desk", "window", "aquarium", "bowl", "bed", "owner-door", "bot", "shoulder", "shelf", "cage"];
var POSES = ["sit", "sleep", "lie", "perch"];
var COLOR = /^#[0-9a-f]{6}$/i;
var ID2 = /^[a-z0-9][a-z0-9-]*$/;
var isObj2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var ROOM_KINDS2 = ["owner", "reception", "clevel", "specialists", "team", "lounge", "corridor", "other"];
function parseSpecies(raw, file, paletteKeys) {
  const errors = [];
  const at = (field, message) => errors.push(`${file}: ${field}: ${message}`);
  if (!isObj2(raw))
    return { species: null, errors: [`${file}: ожидается JSON-объект`] };
  if (raw.format !== ANIMAL_FORMAT)
    at("format", `должно быть ${ANIMAL_FORMAT}`);
  const id = typeof raw.id === "string" && ID2.test(raw.id) ? raw.id : (at("id", "латиница в нижнем регистре, цифры и «-»"), "");
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : (at("name", "нужно название"), "");
  const moves = raw.moves === "fly" ? "fly" : raw.moves === "walk" ? "walk" : (at("moves", 'ожидается "walk" или "fly"'), "walk");
  const speed = typeof raw.speed === "number" && raw.speed > 0 && raw.speed <= 10 ? raw.speed : (at("speed", "тайлов в секунду, больше 0 и не больше 10"), 1);
  const size = Array.isArray(raw.size) ? raw.size : [];
  const [w, h] = size.length === 2 && size.every((n) => Number.isInteger(n) && n >= 4 && n <= 24) ? size : (at("size", "ожидается [ширина, высота], от 4 до 24 пикселей"), [0, 0]);
  const rooms = [];
  if (!Array.isArray(raw.rooms) || raw.rooms.length === 0)
    at("rooms", `ожидается непустой список из: ${ROOM_KINDS2.join(", ")}`);
  else
    for (const r of raw.rooms)
      ROOM_KINDS2.includes(r) ? rooms.push(r) : at("rooms", `${JSON.stringify(r)} — есть: ${ROOM_KINDS2.join(", ")}`);
  const coats = [];
  const slots = new Set;
  const legend = {};
  const sprites = isObj2(raw.sprites) ? raw.sprites : (at("sprites", "ожидается объект { legend, walk, sit, … }"), {});
  if (!isObj2(sprites.legend))
    at("sprites.legend", 'ожидается объект { "a": "#rrggbb" | "@цветПалитры" | "$цветОкраса" }');
  else {
    for (const [ch, c] of Object.entries(sprites.legend)) {
      if ([...ch].length !== 1 || ch === "." || ch === " ")
        at(`sprites.legend.${ch}`, "ключ — один символ, кроме «.» и пробела");
      else if (typeof c === "string" && (COLOR.test(c) || c.startsWith("@") && paletteKeys.has(c.slice(1))))
        legend[ch] = c;
      else if (typeof c === "string" && /^\$[a-z][a-zA-Z0-9]*$/.test(c)) {
        legend[ch] = c;
        slots.add(c.slice(1));
      } else
        at(`sprites.legend.${ch}`, `${JSON.stringify(c)} — ожидается "#rrggbb", "@цветПалитры" или "$цветОкраса"`);
    }
  }
  const frames = (name, required) => {
    const list = sprites[name];
    if (list === undefined) {
      if (required)
        at(`sprites.${name}`, "нужен список кадров");
      return;
    }
    if (!Array.isArray(list) || list.length === 0)
      return at(`sprites.${name}`, "ожидается непустой список кадров"), undefined;
    const out = [];
    list.forEach((frame, i) => {
      if (!Array.isArray(frame) || frame.length !== h)
        return at(`sprites.${name}[${i}]`, `ожидается ${h} строк`);
      for (const [j, row] of frame.entries()) {
        if (typeof row !== "string" || [...row].length !== w)
          return at(`sprites.${name}[${i}][${j}]`, `ожидается строка из ${w} символов`);
        for (const ch of row)
          if (ch !== "." && ch !== " " && !(ch in legend))
            return at(`sprites.${name}[${i}][${j}]`, `символ «${ch}» не описан в legend`);
      }
      out.push(frame);
    });
    return out;
  };
  const walk = frames(moves === "fly" ? "fly" : "walk", true);
  const sit = frames("sit", true);
  const sleep = frames("sleep", false);
  const lie = frames("lie", false);
  const perch = frames("perch", false);
  if (!Array.isArray(raw.coats) || raw.coats.length === 0)
    at("coats", "нужен хотя бы один окрас");
  else
    raw.coats.forEach((c, i) => {
      if (!isObj2(c) || typeof c.id !== "string" || !ID2.test(c.id) || typeof c.name !== "string" || !isObj2(c.colors))
        return at(`coats[${i}]`, 'ожидается { "id", "name", "colors": { … } }');
      const colors = {};
      for (const slot of slots) {
        const v = c.colors[slot];
        if (typeof v === "string" && COLOR.test(v))
          colors[slot] = v;
        else
          at(`coats[${i}].colors.${slot}`, 'нужен цвет "#rrggbb" для каждого $цвета легенды');
      }
      coats.push({ id: c.id, name: c.name, colors });
    });
  const instances = [];
  if (!Array.isArray(raw.instances) || raw.instances.length === 0 || raw.instances.length > 6)
    at("instances", "от 1 до 6 зверей этого вида");
  else
    raw.instances.forEach((it, i) => {
      if (!isObj2(it) || typeof it.id !== "string" || !ID2.test(it.id) || typeof it.name !== "string")
        return at(`instances[${i}]`, 'ожидается { "id", "name", "coat" }');
      const coat = typeof it.coat === "string" && coats.some((c) => c.id === it.coat) ? it.coat : coats[0]?.id ?? "";
      if (it.coat !== undefined && coat !== it.coat)
        at(`instances[${i}].coat`, `нет окраса ${JSON.stringify(it.coat)}`);
      instances.push({ id: `${id}-${it.id}`, name: it.name, coat });
    });
  const routines = [];
  if (!Array.isArray(raw.routines) || raw.routines.length === 0)
    at("routines", "нужна хотя бы одна рутина");
  else
    raw.routines.forEach((r, i) => {
      const f = `routines[${i}]`;
      if (!isObj2(r))
        return at(f, "ожидается объект");
      if (!PLACES.includes(r.at))
        return at(`${f}.at`, `${JSON.stringify(r.at)} — есть: ${PLACES.join(", ")}`);
      if (!POSES.includes(r.pose))
        return at(`${f}.pose`, `${JSON.stringify(r.pose)} — есть: ${POSES.join(", ")}`);
      const pose = r.pose;
      if (pose !== "sit" && !{ sleep, lie, perch }[pose])
        return at(`${f}.pose`, `нет кадров sprites.${pose}`);
      const stay = Array.isArray(r.stay) && r.stay.length === 2 && r.stay.every((n) => typeof n === "number" && n > 0 && n <= 600) && r.stay[0] <= r.stay[1] ? r.stay : null;
      if (!stay)
        return at(`${f}.stay`, "ожидается [от, до] в секундах, до 600");
      const weight = r.weight === undefined ? 1 : typeof r.weight === "number" && r.weight > 0 ? r.weight : (at(`${f}.weight`, "число больше 0"), 0);
      if (!weight)
        return;
      if ((r.at === "shoulder" || r.at === "shelf" || r.at === "cage") && moves !== "fly")
        return at(`${f}.at`, `«${r.at}» — только для летающих (moves: "fly")`);
      routines.push({ id: typeof r.id === "string" ? r.id : `${r.at}-${i}`, at: r.at, pose, stay, weight, follow: r.follow === true });
    });
  if (errors.length || !walk || !sit)
    return { species: null, errors };
  return {
    species: {
      id,
      name,
      author: typeof raw.author === "string" ? raw.author : "",
      license: typeof raw.license === "string" ? raw.license : "",
      moves,
      speed,
      w,
      h,
      rooms,
      coats,
      instances,
      sprites: { legend, walk, sit, ...sleep ? { sleep } : {}, ...lie ? { lie } : {}, ...perch ? { perch } : {} },
      routines
    },
    errors
  };
}
async function loadSpecies(read, paletteKeys) {
  let files;
  try {
    files = await read("index.json");
  } catch (error) {
    return { species: [], errors: [`animals/index.json: ${error.message}`] };
  }
  if (!Array.isArray(files))
    return { species: [], errors: ["animals/index.json: ожидается массив имён файлов"] };
  const species = [];
  const errors = [];
  for (const file of files) {
    if (typeof file !== "string" || !/^[a-z0-9-]+\.json$/.test(file)) {
      errors.push(`animals/index.json: ${JSON.stringify(file)} — ожидается имя файла вида "cat.json"`);
      continue;
    }
    try {
      const parsed = parseSpecies(await read(file), `animals/${file}`, paletteKeys);
      errors.push(...parsed.errors);
      if (parsed.species && species.some((s) => s.id === parsed.species.id))
        errors.push(`animals/${file}: id «${parsed.species.id}» уже есть`);
      else if (parsed.species)
        species.push(parsed.species);
    } catch (error) {
      errors.push(`animals/${file}: ${error.message}`);
    }
  }
  return { species, errors };
}
var ANIMALS_STORAGE_KEY = "animals";
function parseAnimalChoices(raw) {
  const out = {};
  if (!isObj2(raw))
    return out;
  for (const [id, v] of Object.entries(raw)) {
    if (!isObj2(v))
      continue;
    const c = {};
    if (v.off === true)
      c.off = true;
    if (typeof v.coat === "string")
      c.coat = v.coat;
    if (c.off || c.coat)
      out[id] = c;
  }
  return out;
}
var key = (p) => `${p.x},${p.y}`;
function spotsFor(world, species, at, bots) {
  const kinds = new Set(species.rooms);
  const roomKind = (x, y) => world.rooms.find((r) => r.id === world.roomAt[y * world.width + x])?.kind;
  const inRooms = (x, y) => kinds.has(roomKind(x, y));
  const floor = (x, y) => walkable(world, x, y) && world.tiles[y * world.width + x] === "floor";
  const seats = new Set(world.desks.map((d) => key(d.seat)));
  const free = (x, y) => floor(x, y) && !seats.has(`${x},${y}`) && inRooms(x, y);
  const near = (x, y) => {
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]])
      if (free(x + dx, y + dy))
        return { x: x + dx, y: y + dy };
    return null;
  };
  const items = (types) => world.furniture.filter((f) => types.includes(f.type) && kinds.has(world.rooms.find((r) => r.id === f.room)?.kind));
  const out = [];
  switch (at) {
    case "anywhere":
      for (let y = 0;y < world.height; y += 2)
        for (let x = 0;x < world.width; x += 2)
          if (free(x, y))
            out.push({ x, y, dy: 0, facing: (x + y) % 4 ? "left" : "right" });
      break;
    case "sofa":
      for (const s of world.spots)
        if (s.kind === "sofa" && inRooms(s.x, s.y))
          out.push({ x: s.x, y: s.y, dy: -5, facing: "right" });
      break;
    case "desk":
      for (const d of world.desks) {
        if (!kinds.has(d.roomKind))
          continue;
        const a = near(d.x + 1, d.y);
        if (a)
          out.push({ ...a, perch: { x: d.x + 1, y: d.y }, dy: -9, facing: "left" });
      }
      break;
    case "window":
      for (const f of items(["window"])) {
        const a = { x: f.x + Math.floor(f.w / 2), y: f.y + 1 };
        if (free(a.x, a.y))
          out.push({ ...a, perch: { x: a.x, y: f.y }, dy: 2, facing: "right" });
      }
      break;
    case "aquarium":
      for (const f of items(["aquarium"])) {
        const a = { x: f.x, y: f.y + f.h };
        if (free(a.x, a.y))
          out.push({ ...a, dy: 0, facing: "right" });
      }
      break;
    case "bowl":
      for (const f of items(["pet-bowl"])) {
        const a = near(f.x, f.y);
        if (a)
          out.push({ ...a, dy: 0, facing: a.x < f.x ? "right" : "left" });
      }
      break;
    case "bed":
      for (const f of items(["pet-bed"]))
        out.push({ x: f.x, y: f.y, dy: -2, facing: "right" });
      break;
    case "owner-door": {
      const door = world.doors.find((d) => d.owner);
      if (door) {
        for (const [dx, dy] of [[-2, 1], [2, 1], [-1, 2], [1, 2]])
          if (free(door.x + dx, door.y + dy))
            out.push({ x: door.x + dx, y: door.y + dy, dy: 0, facing: dx < 0 ? "right" : "left" });
      }
      break;
    }
    case "bot":
      for (const b of bots) {
        if (b.walking)
          continue;
        const bx = Math.round(b.x);
        const by = Math.round(b.y);
        const a = near(bx, by);
        if (a)
          out.push({ ...a, dy: 0, facing: a.x < bx ? "right" : "left", follow: b.key });
      }
      break;
    case "shoulder":
      for (const b of bots)
        if (!b.walking && kinds.has(roomKind(Math.round(b.x), Math.round(b.y))))
          out.push({ x: Math.round(b.x), y: Math.round(b.y), perch: { x: Math.round(b.x), y: Math.round(b.y) }, dy: -15, facing: "right", follow: b.key });
      break;
    case "shelf":
      for (const f of items(["bookshelf"]))
        out.push({ x: f.x, y: f.y, perch: { x: f.x + (f.w > 1 ? 1 : 0), y: f.y }, dy: -18, facing: "left" });
      break;
    case "cage":
      for (const f of items(["bird-cage"]))
        out.push({ x: f.x, y: f.y, perch: { x: f.x, y: f.y }, dy: -9, facing: "right" });
      break;
  }
  return out;
}
var DOING = {
  anywhere: "гуляет",
  sofa: "на диване",
  desk: "на столе",
  window: "на подоконнике",
  aquarium: "смотрит на рыбок",
  bowl: "у миски",
  bed: "на лежанке",
  "owner-door": "у двери CEO",
  bot: "рядом с ботом",
  shoulder: "на плече у бота",
  shelf: "на шкафу",
  cage: "в клетке"
};

class Zoo {
  world;
  random;
  states = new Map;
  last = 0;
  constructor(world, random = Math.random) {
    this.world = world;
    this.random = random;
  }
  sync(species, choices, now) {
    const want = new Set;
    for (const sp of species) {
      for (const it of sp.instances) {
        if (choices[it.id]?.off)
          continue;
        want.add(it.id);
        const coat = sp.coats.some((c) => c.id === choices[it.id]?.coat) ? choices[it.id].coat : it.coat;
        const s = this.states.get(it.id);
        if (s) {
          s.coat = coat;
          s.species = sp;
          continue;
        }
        const first = this.pickSpot(sp, sp.routines[0], [], it.id);
        const start = first ?? this.anyFloor(sp);
        if (!start)
          continue;
        const at = start.perch ?? start;
        const until = first ? now + this.stay(sp.routines[0]) : now + 3000;
        this.states.set(it.id, { id: it.id, species: sp, coat, x: at.x, y: at.y, dy: start.dy, path: [], progress: 0, flight: null, routine: first ? sp.routines[0] : null, spot: start, until, check: now, facing: start.facing, walked: 0 });
      }
    }
    for (const id of [...this.states.keys()])
      if (!want.has(id))
        this.states.delete(id);
  }
  stay(r) {
    return (r.stay[0] + (r.stay[1] - r.stay[0]) * this.random()) * 1000;
  }
  anyFloor(sp) {
    const all = spotsFor(this.world, sp, "anywhere", []);
    return all.length ? all[Math.floor(this.random() * all.length)] : null;
  }
  pickSpot(sp, r, bots, self) {
    const taken = new Set;
    for (const s of this.states.values()) {
      if (s.id === self || !s.spot)
        continue;
      taken.add(key(s.spot.perch ?? s.spot));
    }
    const list = spotsFor(this.world, sp, r.at, bots).filter((s) => !taken.has(key(s.perch ?? s)));
    return list.length ? list[Math.floor(this.random() * list.length)] : null;
  }
  nextRoutine(sp) {
    const total = sp.routines.reduce((a, r) => a + r.weight, 0);
    let roll = this.random() * total;
    for (const r of sp.routines) {
      roll -= r.weight;
      if (roll <= 0)
        return r;
    }
    return sp.routines[sp.routines.length - 1];
  }
  go(s, spot, r, now) {
    const prev = s.spot;
    s.routine = r;
    s.spot = spot;
    s.until = now + this.stay(r);
    s.check = now + 4000;
    const goal = spot.perch ?? spot;
    if (s.species.moves === "fly") {
      const from = { x: s.x, y: s.y };
      const length = Math.max(0.5, Math.hypot(goal.x - from.x, goal.y - from.y));
      s.flight = { from, to: goal, fromDy: s.dy, toDy: spot.dy, t: 0, length };
      s.path = [];
      return;
    }
    if (prev?.perch) {
      s.x = prev.x;
      s.y = prev.y;
    }
    const start = { x: Math.round(s.x), y: Math.round(s.y) };
    s.dy = 0;
    const path = findPath(this.world, start, { x: spot.x, y: spot.y });
    s.path = path ?? [];
    s.progress = 0;
    if (!path) {
      s.x = spot.x;
      s.y = spot.y;
    }
  }
  tick(now, bots) {
    const dt = this.last ? Math.min(500, now - this.last) : 0;
    this.last = now;
    let changed = false;
    const botAt = new Map(bots.map((b) => [b.key, b]));
    for (const s of this.states.values()) {
      const step = s.species.speed * dt / 1000;
      if (s.flight) {
        const f = s.flight;
        f.t = Math.min(1, f.t + step / f.length);
        s.x = f.from.x + (f.to.x - f.from.x) * f.t;
        s.y = f.from.y + (f.to.y - f.from.y) * f.t;
        s.dy = f.fromDy + (f.toDy - f.fromDy) * f.t - Math.sin(Math.PI * f.t) * Math.min(24, 6 + f.length * 2);
        if (f.to.x !== f.from.x)
          s.facing = f.to.x > f.from.x ? "right" : "left";
        s.walked += step;
        if (f.t >= 1) {
          s.flight = null;
          s.dy = s.spot?.dy ?? 0;
          s.facing = s.spot?.facing ?? s.facing;
        }
        changed = true;
        continue;
      }
      if (s.path.length) {
        let budget = step;
        while (budget > 0 && s.path.length) {
          const next = s.path[0];
          if (next.x !== s.x)
            s.facing = next.x > s.x ? "right" : "left";
          const d = Math.min(budget, 1 - s.progress);
          s.progress += d;
          s.walked += d;
          budget -= d;
          if (s.progress >= 1 - 0.000000001) {
            s.x = next.x;
            s.y = next.y;
            s.progress = 0;
            s.path.shift();
          }
        }
        if (!s.path.length && s.spot) {
          if (s.spot.perch) {
            s.x = s.spot.perch.x;
            s.y = s.spot.perch.y;
          }
          s.dy = s.spot.dy;
          s.facing = s.spot.facing;
        }
        changed = true;
        continue;
      }
      if (s.spot?.follow) {
        const b = botAt.get(s.spot.follow);
        if (!b)
          s.until = now;
        else if (s.routine?.at === "shoulder") {
          if (b.walking) {
            s.until = now;
          } else if (Math.round(b.x) !== s.x || Math.round(b.y) !== s.y) {
            s.x = Math.round(b.x);
            s.y = Math.round(b.y);
            changed = true;
          }
        } else if (s.routine?.follow && now >= s.check) {
          s.check = now + 2000;
          const d = Math.abs(b.x - s.x) + Math.abs(b.y - s.y);
          if (d > 2.5) {
            const again = spotsFor(this.world, s.species, "bot", [{ ...b, walking: false }])[0];
            if (again) {
              const until = s.until;
              this.go(s, again, s.routine, now);
              s.until = until;
              changed = true;
            }
          }
        }
      }
      if (now >= s.until) {
        const r = this.nextRoutine(s.species);
        const spot = this.pickSpot(s.species, r, bots, s.id);
        if (spot)
          this.go(s, spot, r, now);
        else
          s.until = now + 5000;
        changed = true;
      }
    }
    return changed;
  }
  moving() {
    for (const s of this.states.values())
      if (s.path.length || s.flight)
        return true;
    return this.states.size > 0;
  }
  nextAt() {
    let at = Infinity;
    for (const s of this.states.values())
      at = Math.min(at, s.path.length || s.flight ? 0 : s.until);
    return at;
  }
  views(now, ambientFrame) {
    return [...this.states.values()].map((s) => {
      const next = s.path[0];
      const x = next ? s.x + (next.x - s.x) * s.progress : s.x;
      const y = next ? s.y + (next.y - s.y) * s.progress : s.y;
      const moving = !!next || !!s.flight;
      const pose = moving ? s.species.moves === "fly" ? "fly" : "walk" : s.routine?.pose ?? "sit";
      const frames = pose === "walk" || pose === "fly" ? s.species.sprites.walk : s.species.sprites[pose] ?? s.species.sprites.sit;
      const frame = moving ? Math.floor(s.walked * 4) % frames.length : Math.floor(ambientFrame / 3) % frames.length;
      const over = !moving && s.routine?.at === "shoulder" ? s.spot?.follow : undefined;
      return { id: s.id, species: s.species.id, coat: s.coat, x, y, dy: s.dy, pose, facing: s.facing, frame, ...over ? { over } : {}, doing: moving ? s.species.moves === "fly" ? "летает" : "идёт" : DOING[s.routine?.at ?? "anywhere"] };
    });
  }
  routineOf(id) {
    return this.states.get(id)?.routine ?? null;
  }
}
function framesOf(sp, pose) {
  if (pose === "walk" || pose === "fly")
    return sp.sprites.walk;
  return sp.sprites[pose] ?? sp.sprites.sit;
}
function legendColor(value, coat, palette) {
  if (value.startsWith("$"))
    return coat?.colors[value.slice(1)] ?? null;
  if (value.startsWith("@"))
    return palette[value.slice(1)] ?? null;
  return value;
}

// @plugin/engine/life.ts
var REST_THINGS = {
  "coffee-machine": "у кофемашины",
  "water-cooler": "у кулера",
  aquarium: "смотрит на рыбок",
  bookshelf: "у книжного шкафа",
  fridge: "заглянул в холодильник",
  microwave: "греет обед в микроволновке",
  window: "смотрит в окно"
};
var SHARED = new Set(["lounge", "reception", "corridor"]);
var key2 = (p) => `${p.x},${p.y}`;
function stopsOf(world) {
  const rooms = new Map(world.rooms.map((r) => [r.id, r]));
  const seats = new Set(world.desks.map((d) => key2(d.seat)));
  const free = (x, y) => walkable(world, x, y) && world.tiles[y * world.width + x] === "floor" && !seats.has(`${x},${y}`);
  const rest = [];
  const seen = new Set;
  const add = (list, stop) => {
    if (seen.has(key2(stop)))
      return;
    seen.add(key2(stop));
    list.push(stop);
  };
  for (const item of world.furniture) {
    const doing = REST_THINGS[item.type];
    if (!doing || !SHARED.has(rooms.get(item.room)?.kind ?? ""))
      continue;
    const x = item.x + Math.floor((item.w - 1) / 2);
    const y = item.type === "window" ? item.y + 1 : item.y + item.h;
    if (free(x, y))
      add(rest, { x, y, facing: "up", pose: "stand", doing });
  }
  for (const spot of world.spots) {
    if (spot.kind === "kitchen")
      add(rest, { x: spot.x, y: spot.y, facing: spot.facing, pose: "stand", doing: "на кухне" });
    if (spot.kind === "sofa")
      add(rest, { x: spot.x, y: spot.y, facing: "down", pose: "sofa", doing: "сидит на диване" });
  }
  const wait = [];
  const door = world.doors.find((d) => d.owner);
  const reception = world.rooms.find((r) => r.kind === "reception");
  seen.clear();
  if (door && reception) {
    for (const spot of world.spots.filter((s) => s.kind === "owner-wait"))
      add(wait, { x: spot.x, y: spot.y, facing: "up", pose: "wait", doing: "ждёт у двери CEO" });
    for (let y = reception.y + 1;y < reception.y + reception.h - 1; y += 1) {
      for (let x = reception.x + 1;x < reception.x + reception.w - 1; x += 1) {
        const far = Math.abs(x - door.x) + Math.abs(y - door.y);
        if (far > 7 || !free(x, y))
          continue;
        add(wait, { x, y, facing: far > 3 ? "left" : "up", pose: "wait", doing: "ходит по приёмной с табличкой" });
      }
    }
    for (const item of world.furniture) {
      if (item.type !== "aquarium" || item.room !== reception.id)
        continue;
      const s = { x: item.x, y: item.y + item.h };
      if (free(s.x, s.y))
        wait.push({ ...s, facing: "up", pose: "wait", doing: "ждёт и смотрит на рыбок" });
    }
  }
  return { rest, wait, home: homeStops(world, free) };
}
function homeStops(world, free) {
  const out = new Map;
  for (const room of world.rooms.filter((r) => r.kind === "clevel")) {
    const desk = world.desks.find((d) => d.room === room.id);
    if (!desk)
      continue;
    const list = [
      { ...desk.seat, facing: "down", pose: "phone", doing: "у себя в кабинете, в телефоне" },
      { ...desk.seat, facing: "down", pose: "rock", doing: "у себя, качается на стуле" },
      { ...desk.seat, facing: "down", pose: "feet", doing: "у себя, закинул ноги на стол" }
    ];
    const inRoom = (x, y) => world.roomAt[y * world.width + x] === room.id && free(x, y);
    for (const f of world.furniture.filter((i) => i.room === room.id)) {
      if (f.type === "plant" || f.type === "big-plant" || f.type === "flowers") {
        if (inRoom(f.x - 1, f.y))
          list.push({ x: f.x - 1, y: f.y, facing: "right", pose: "water", doing: "у себя, поливает цветок" });
        else if (inRoom(f.x + 1, f.y))
          list.push({ x: f.x + 1, y: f.y, facing: "left", pose: "water", doing: "у себя, поливает цветок" });
      }
      if (f.type === "window") {
        const x = f.x + Math.floor((f.w - 1) / 2);
        if (inRoom(x, f.y + 1))
          list.push({ x, y: f.y + 1, facing: "up", pose: "window", doing: "у себя, смотрит в окно" });
      }
    }
    const cx = room.x + Math.floor(room.w / 2);
    const cy = room.y + Math.floor(room.h / 2) + 2;
    for (const [x, y] of [[cx, cy], [cx - 1, cy], [cx + 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
      if (inRoom(x, y) && inRoom(x - 1, y) && inRoom(x + 1, y)) {
        list.push({ x, y, facing: "down", pose: "ball", doing: "у себя, пинает мяч" });
        break;
      }
    }
    out.set(room.id, list);
  }
  return out;
}
function modeFor(base) {
  if (base.place === "owner-wait")
    return "wait";
  if ((base.place === "sofa" || base.place === "kitchen") && base.bubble === null)
    return "rest";
  return null;
}
var DWELL = { rest: [8, 24], wait: [3, 9] };
var EVENT_HOLD_MS = 20000;

class Life {
  routines = new Map;
  stops;
  random;
  constructor(world, random = Math.random) {
    this.stops = stopsOf(world);
    this.random = random;
  }
  dwell(mode) {
    const [a, b] = DWELL[mode];
    return (a + (b - a) * this.random()) * 1000;
  }
  interrupt(key, now, hold = EVENT_HOLD_MS) {
    const r = this.routines.get(key);
    if (!r)
      return;
    if (hold < EVENT_HOLD_MS)
      r.next = Math.max(r.next, now + hold);
    else {
      r.stop = null;
      r.next = now + hold;
    }
  }
  nextAt() {
    let at = Infinity;
    for (const r of this.routines.values())
      at = Math.min(at, r.next);
    return at;
  }
  positions(base, except) {
    const out = [];
    for (const [k, r] of this.routines) {
      if (k === except || r.mode !== "rest")
        continue;
      const t = r.stop ?? base.get(k);
      if (t)
        out.push({ x: t.x, y: t.y });
    }
    return out;
  }
  modeOf(key) {
    return this.routines.get(key)?.mode ?? null;
  }
  plan(base, now, homes = new Map) {
    const out = new Map(base);
    for (const k of [...this.routines.keys()])
      if (!base.has(k))
        this.routines.delete(k);
    const taken = new Map;
    for (const [k, t] of base)
      taken.set(key2(t), k);
    for (const [k, r] of this.routines)
      if (r.stop)
        taken.set(key2(r.stop), k);
    const free = (s, who) => !taken.has(key2(s)) || taken.get(key2(s)) === who;
    for (const [k, t] of [...base].sort(([a], [b]) => a < b ? -1 : 1)) {
      const mode = modeFor(t);
      if (!mode) {
        this.routines.delete(k);
        continue;
      }
      const id = `${mode}|${t.place}|${t.slot}|${t.bubble ?? ""}`;
      let r = this.routines.get(k);
      if (!r || r.base !== id) {
        const own = mode === "rest" && (this.stops.home.get(homes.get(k) ?? "")?.length ?? 0) > 0;
        r = { mode, base: id, stop: null, next: now + this.dwell(mode) / 2, home: own && this.random() < 0.5 };
        this.routines.set(k, r);
      }
      if (now >= r.next) {
        const before = r.stop;
        const homeList = this.stops.home.get(homes.get(k) ?? "") ?? [];
        if (mode === "rest" && homeList.length && this.random() < 0.2)
          r.home = !r.home;
        if (!homeList.length)
          r.home = false;
        const source = r.home ? homeList : this.stops[mode];
        const list = source.filter((s) => (r.home || free(s, k)) && key2(s) !== key2(t) && (!before || key2(s) !== key2(before) || s.pose !== before.pose));
        const home = r.stop !== null && !r.home && this.random() < (mode === "wait" ? 0.4 : 0.25);
        if (before)
          taken.delete(key2(before));
        const others = mode === "rest" && !r.home ? this.positions(base, k) : [];
        const near = list.filter((s) => others.some((o) => Math.abs(o.x - s.x) + Math.abs(o.y - s.y) <= 2));
        const pool = near.length && this.random() < 0.5 ? near : list;
        r.stop = home || pool.length === 0 ? null : pool[Math.floor(this.random() * pool.length)];
        const far = r.stop ? Math.abs(r.stop.x - t.x) + Math.abs(r.stop.y - t.y) : 4;
        r.next = now + far / 6 * 1000 + this.dwell(mode);
      }
      if (r.stop) {
        taken.set(key2(r.stop), k);
        out.set(k, { ...t, x: r.stop.x, y: r.stop.y, facing: r.stop.facing, pose: r.stop.pose, doing: r.stop.doing, routine: mode });
      } else {
        out.set(k, { ...t, routine: mode });
      }
    }
    return out;
  }
}
var CHAT_ICONS = ["coffee", "talk", "dots", "laugh", "chart", "fish"];
var CHAT_TURN_MS = 2600;
function mix(...values) {
  let h = 2166136261;
  for (const v of values)
    h = Math.imul(h ^ (v | 0), 16777619);
  h ^= h >>> 13;
  return Math.imul(h, 2246822507) >>> 0;
}
function textHash(text) {
  let h = 2166136261;
  for (let i = 0;i < text.length; i += 1)
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
function chatClouds(bots, now) {
  const idle = bots.filter((b) => b.resting).sort((a, b) => a.key < b.key ? -1 : 1);
  const group = new Map;
  let groups = 0;
  for (const b of idle) {
    if (group.has(b.key))
      continue;
    const members = [b];
    group.set(b.key, groups);
    for (let i = 0;i < members.length; i += 1) {
      for (const o of idle) {
        if (group.has(o.key))
          continue;
        if (Math.abs(o.x - members[i].x) + Math.abs(o.y - members[i].y) <= 2.01) {
          group.set(o.key, groups);
          members.push(o);
        }
      }
    }
    groups += 1;
  }
  const out = new Map;
  for (let g = 0;g < groups; g += 1) {
    const members = idle.filter((b) => group.get(b.key) === g);
    if (members.length < 2)
      continue;
    const id = textHash(members.map((m) => m.key).join("|"));
    const turn = Math.floor(now / CHAT_TURN_MS);
    if (now % CHAT_TURN_MS > CHAT_TURN_MS * 0.8)
      continue;
    const speaker = members[(turn + id) % members.length];
    out.set(speaker.key, CHAT_ICONS[mix(id, turn) % CHAT_ICONS.length]);
  }
  return out;
}

// @plugin/engine/lights.ts
var LIGHT_SPECS = {
  "floor-lamp": { color: "#ffc879", radius: 60, strength: 0.95, dx: 8, dy: -6, when: "night" },
  "wall-lamp": { color: "#ffd38a", radius: 46, strength: 0.9, dx: 8, dy: 10, when: "night" },
  "desk-lamp": { color: "#ffd27a", radius: 42, strength: 0.9, dx: 11, dy: 2, when: "night" },
  candles: { color: "#ffa94d", radius: 36, strength: 0.85, dx: 8, dy: 3, flicker: true, when: "night" },
  "ceo-desk": { color: "#ffd27a", radius: 48, strength: 0.9, dx: 41, dy: 12, when: "night" },
  "night-light": { color: "#ffd9a0", radius: 26, strength: 0.7, dx: 8, dy: 9, when: "night" },
  garland: { color: "#ffcf70", radius: 16, strength: 0.5, dx: 8, dy: 6, when: "night" },
  "neon-sign": { color: "#ff6fc8", radius: 30, strength: 0.6, dx: 16, dy: 8, when: "night" },
  aquarium: { color: "#5fd6ff", radius: 30, strength: 0.55, dx: 16, dy: -3, when: "night" },
  "server-rack": { color: "#5df08a", radius: 12, strength: 0.4, dx: 11, dy: -4, when: "night" },
  "device-stand": { color: "#8fd0ff", radius: 26, strength: 0.45, dx: 16, dy: -6, when: "night" },
  microwave: { color: "#ffd56a", radius: 26, strength: 0.75, dx: 8, dy: -5, when: "use" },
  "coffee-machine": { color: "#ffb35c", radius: 22, strength: 0.65, dx: 8, dy: -4, when: "use" },
  fridge: { color: "#dff2ff", radius: 30, strength: 0.75, dx: 8, dy: 0, when: "use" }
};
var ACCENT_MAX = 4 * TILE;
var VARIANT_LIGHT = {
  "garland:rainbow": { color: "#d9b0ff" },
  "neon-sign:heart": { color: "#ff5f8a" },
  "neon-sign:247": { color: "#5ff0ff" },
  "desk-lamp:": { color: "#e8f0a0" },
  "night-light:star": { color: "#fff2a8" },
  "wall-lamp:bulb": { color: "#fff0c0" }
};
var SWITCHABLE = new Set(["floor-lamp", "wall-lamp", "desk-lamp", "candles", "garland", "neon-sign", "night-light"]);
var keys = new WeakMap;
function lightKey(item) {
  let key = keys.get(item);
  if (key === undefined) {
    key = `${item.room}:${item.type}:${item.x},${item.y}`;
    keys.set(item, key);
  }
  return key;
}
var APPLIANCES = new Set(["microwave", "coffee-machine", "fridge"]);
function standTile(item) {
  return { x: item.x + Math.floor((item.w - 1) / 2), y: item.y + item.h };
}
function appliancesInUse(world, actors) {
  const out = new Set;
  for (const item of world.furniture) {
    if (!APPLIANCES.has(item.type))
      continue;
    const at = standTile(item);
    if (actors.some((a) => !a.walking && a.target.x === at.x && a.target.y === at.y && a.target.facing === "up"))
      out.add(lightKey(item));
  }
  return out;
}
var SCREEN_LIGHT = {
  code: "#8fd0ff",
  logs: "#7dffa0",
  chart: "#a8ffb0",
  chat: "#ffc6e8",
  "saver-logo": "#9fb4ff",
  "saver-stars": "#c8d4ff",
  off: "#000000"
};
function roomScreen(world, room) {
  if (!room)
    return null;
  let byRoom = officeScreens.get(world);
  if (!byRoom) {
    byRoom = new Map;
    for (const f of world.furniture) {
      if (f.type === "server-rack")
        byRoom.set(f.room, "logs");
      else if ((f.type === "chart" || f.type === "trophy") && byRoom.get(f.room) !== "logs")
        byRoom.set(f.room, "chart");
    }
    officeScreens.set(world, byRoom);
  }
  return byRoom.get(room) ?? null;
}
var officeScreens = new WeakMap;
function workScreen(role, office) {
  const r = role.toLowerCase();
  if (/cto|tech|dev|eng|sre|ops/.test(r))
    return "logs";
  if (/cso|sales|cmo|market|cfo|fin/.test(r))
    return "chart";
  if (/assist|secret|ассист/.test(r))
    return "chat";
  return office ?? "code";
}
function screenOf(desk) {
  if (desk.working)
    return workScreen(desk.role, desk.office);
  if (!desk.owned)
    return "off";
  let h = 0;
  for (const ch of desk.key)
    h = h * 31 + ch.charCodeAt(0) >>> 0;
  return h % 2 ? "saver-stars" : "saver-logo";
}
var hexOk = (c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
function collectLights(world, inputs) {
  if (!inputs.on)
    return [];
  const out = [];
  for (const item of world.furniture) {
    const base = LIGHT_SPECS[item.type];
    if (!base)
      continue;
    const key = lightKey(item);
    if (base.when === "use" && !inputs.using.has(key))
      continue;
    if (base.when === "night" && inputs.off.has(key))
      continue;
    const look = inputs.look?.(item) ?? null;
    const variant = look?.variant ?? item.variant ?? "";
    const spec = { ...base, ...VARIANT_LIGHT[`${item.type}:${variant}`] };
    const color = hexOk(look?.light?.color) ? look.light.color : spec.color;
    const radius = Math.min(ACCENT_MAX, typeof look?.light?.radius === "number" ? Math.max(4, look.light.radius) : spec.radius);
    const ox = item.x * TILE;
    const oy = item.y * TILE;
    if (item.type === "garland") {
      const rainbow = ["#ff7a7a", "#ffd36b", "#7dff9a", "#7ac8ff", "#d9a0ff"];
      for (let i = 0;i < item.w; i += 1) {
        out.push({ key: `${key}#${i}`, x: ox + i * TILE + spec.dx, y: oy + spec.dy, radius, color: variant === "rainbow" && !look?.light?.color ? rainbow[i % rainbow.length] : color, strength: spec.strength, flicker: false, room: item.room });
      }
      continue;
    }
    out.push({ key, x: ox + spec.dx, y: oy + spec.dy, radius, color, strength: spec.strength, flicker: !!spec.flicker, room: item.room });
  }
  for (const desk of world.desks) {
    const kind = inputs.screens.get(desk.id) ?? "off";
    if (kind === "off")
      continue;
    const saver = kind.startsWith("saver");
    const x = desk.x * TILE + TILE;
    const y = desk.facing === "up" ? desk.y * TILE - 2 : desk.y * TILE - 4;
    out.push({ key: `screen:${desk.id}`, x, y, radius: saver ? 12 : 26, color: SCREEN_LIGHT[kind], strength: saver ? 0.3 : 0.6, flicker: false, room: desk.room });
  }
  return out;
}
var ROOM_FADE_MS = 700;
var CORRIDOR_LEVEL = 0.45;
function occupiedRooms(world, people) {
  const out = new Set;
  for (const p of people) {
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    if (x < 0 || y < 0 || x >= world.width || y >= world.height)
      continue;
    const room = world.roomAt[y * world.width + x];
    if (room && world.tiles[y * world.width + x] === "floor")
      out.add(room);
  }
  return out;
}
function roomTargets(world, occupied) {
  return new Map(world.rooms.map((r) => [r.id, r.kind === "corridor" ? CORRIDOR_LEVEL : occupied.has(r.id) ? 1 : 0]));
}

class RoomLights {
  levels = new Map;
  targets = new Map;
  at = null;
  set(targets, now, snap = false) {
    this.step(now);
    const first = this.levels.size === 0;
    this.targets = new Map(targets);
    if (first || snap)
      for (const [k, v] of targets)
        this.levels.set(k, v);
  }
  step(now) {
    const dt = this.at === null ? 0 : Math.max(0, now - this.at);
    this.at = now;
    const d = dt / ROOM_FADE_MS;
    for (const [k, target] of this.targets) {
      const v = this.levels.get(k) ?? target;
      this.levels.set(k, v < target ? Math.min(target, v + d) : Math.max(target, v - d));
    }
  }
  moving() {
    for (const [k, t] of this.targets)
      if (Math.abs((this.levels.get(k) ?? t) - t) > 0.000001)
        return true;
    return false;
  }
  get now() {
    return this.levels;
  }
  signature() {
    return [...this.levels].map(([k, v]) => `${k}:${Math.round(v * 64)}`).sort().join(",");
  }
}
function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
var DOOR_PASS = 0.35;
var BEYOND_DOOR = 0.25;
function lightReach(world, light) {
  const W = world.width;
  const H = world.height;
  const reach = new Map;
  let tx = Math.floor(light.x / TILE);
  let ty = Math.floor(light.y / TILE);
  const kind = (x, y) => x < 0 || y < 0 || x >= W || y >= H ? "void" : world.tiles[y * W + x];
  if (kind(tx, ty) !== "floor" && kind(tx, ty + 1) === "floor")
    ty += 1;
  if (kind(tx, ty) !== "floor" && kind(tx, ty) !== "door")
    return reach;
  const maxTiles = Math.ceil(light.radius / TILE) + 1;
  reach.set(ty * W + tx, 1);
  const queue = [[tx, ty]];
  while (queue.length) {
    const [x, y] = queue.shift();
    const m = reach.get(y * W + x);
    const here = kind(x, y);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (Math.abs(nx - tx) > maxTiles || Math.abs(ny - ty) > maxTiles)
        continue;
      const k = kind(nx, ny);
      if (k !== "floor" && k !== "door")
        continue;
      const next = k === "door" ? m * DOOR_PASS : here === "door" ? m * BEYOND_DOOR : m;
      const i = ny * W + nx;
      if ((reach.get(i) ?? 0) >= next - 0.000000001)
        continue;
      reach.set(i, next);
      queue.push([nx, ny]);
    }
  }
  for (const [i, m] of [...reach]) {
    const x = i % W;
    const y = Math.floor(i / W);
    if (kind(x, y) === "floor" && kind(x, y - 1) === "wall")
      reach.set((y - 1) * W + x, Math.max(reach.get((y - 1) * W + x) ?? 0, m));
  }
  return reach;
}
var LIGHT_CELL = 2;
var ROOM_LIT = 0.72;
function lampField(world, lights) {
  const C = LIGHT_CELL;
  const w = Math.ceil(world.width * TILE / C);
  const h = Math.ceil(world.height * TILE / C);
  const W = world.width;
  const H = world.height;
  const dark = new Float32Array(w * h).fill(1);
  const tr = new Float32Array(w * h);
  const tg = new Float32Array(w * h);
  const tb = new Float32Array(w * h);
  const tw = new Float32Array(w * h);
  for (const light of lights) {
    const reach = lightReach(world, light);
    if (!reach.size)
      continue;
    const [r, g, b] = rgb(light.color);
    const top = Math.max(r, g, b, 1);
    const R = Math.min(ACCENT_MAX, light.radius);
    const x0 = Math.max(0, Math.floor((light.x - R) / C));
    const x1 = Math.min(w - 1, Math.ceil((light.x + R) / C));
    const y0 = Math.max(0, Math.floor((light.y - R) / C));
    const y1 = Math.min(h - 1, Math.ceil((light.y + R) / C));
    const gx0 = Math.max(0, Math.floor(x0 * C / TILE) - 1);
    const gy0 = Math.max(0, Math.floor(y0 * C / TILE) - 1);
    const gw = Math.min(W - 1, Math.floor(x1 * C / TILE) + 1) - gx0 + 1;
    const gh = Math.min(H - 1, Math.floor(y1 * C / TILE) + 1) - gy0 + 1;
    const grid = new Float32Array(gw * gh);
    for (const [i, m] of reach) {
      const gx = i % W - gx0;
      const gy = Math.floor(i / W) - gy0;
      if (gx >= 0 && gy >= 0 && gx < gw && gy < gh)
        grid[gy * gw + gx] = m;
    }
    const at = (tx, ty) => {
      const gx = tx - gx0;
      const gy = ty - gy0;
      return gx < 0 || gy < 0 || gx >= gw || gy >= gh ? 0 : grid[gy * gw + gx];
    };
    for (let cy = y0;cy <= y1; cy += 1) {
      const py = cy * C + C / 2;
      const dy = (py - light.y) * 1.1;
      const fy = py / TILE - 0.5;
      const iy = Math.floor(fy);
      const ay = fy - iy;
      for (let cx = x0;cx <= x1; cx += 1) {
        const px = cx * C + C / 2;
        const dx = px - light.x;
        const dd = dx * dx + dy * dy;
        if (dd >= R * R)
          continue;
        const own = at(Math.floor(px / TILE), Math.floor(py / TILE));
        if (own <= 0)
          continue;
        const fx = px / TILE - 0.5;
        const ix = Math.floor(fx);
        const ax = fx - ix;
        let v00 = at(ix, iy);
        let v10 = at(ix + 1, iy);
        let v01 = at(ix, iy + 1);
        let v11 = at(ix + 1, iy + 1);
        if (v00 <= 0)
          v00 = own;
        if (v10 <= 0)
          v10 = own;
        if (v01 <= 0)
          v01 = own;
        if (v11 <= 0)
          v11 = own;
        const m = (v00 * (1 - ax) + v10 * ax) * (1 - ay) + (v01 * (1 - ax) + v11 * ax) * ay;
        const li = Math.min(1, light.strength * Math.pow(1 - Math.sqrt(dd) / R, 1.3) * m);
        const i = cy * w + cx;
        dark[i] *= 1 - li;
        tr[i] += r / top * li;
        tg[i] += g / top * li;
        tb[i] += b / top * li;
        tw[i] += li;
      }
    }
  }
  const l = new Float32Array(w * h);
  for (let i = 0;i < w * h; i += 1) {
    l[i] = 1 - dark[i];
    if (tw[i] > 0) {
      tr[i] /= tw[i];
      tg[i] /= tw[i];
      tb[i] /= tw[i];
    }
  }
  return { w, h, l, tr, tg, tb };
}
function buildLightMap(world, levels, field, night, lit) {
  const W = world.width;
  const H = world.height;
  const C = LIGHT_CELL;
  const { w, h } = field;
  const out = new Uint8ClampedArray(w * h * 4);
  const [dr, dg, db] = rgb(night.color);
  const [lr, lg, lb] = rgb(lit.color);
  const levelAt = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H)
      return -1;
    const i = y * W + x;
    if (world.tiles[i] !== "floor")
      return -1;
    return levels.get(world.roomAt[i] ?? "") ?? 0;
  };
  const tileLevel = new Float32Array(W * H);
  for (let y = 0;y < H; y += 1) {
    for (let x = 0;x < W; x += 1) {
      const i = y * W + x;
      if (world.tiles[i] === "void") {
        tileLevel[i] = -1;
        continue;
      }
      let l = levelAt(x, y);
      if (l < 0)
        l = levelAt(x, y + 1) >= 0 ? levelAt(x, y + 1) : Math.max(levelAt(x - 1, y), levelAt(x + 1, y), levelAt(x, y - 1));
      if (l < 0)
        l = Math.max(0, levelAt(x - 1, y + 1), levelAt(x + 1, y + 1), levelAt(x - 1, y - 1), levelAt(x + 1, y - 1));
      tileLevel[i] = l;
    }
  }
  for (let cy = 0;cy < h; cy += 1) {
    const ty = Math.floor(cy * C / TILE);
    for (let cx = 0;cx < w; cx += 1) {
      const level = tileLevel[ty * W + Math.floor(cx * C / TILE)];
      if (level < 0)
        continue;
      const i = cy * w + cx;
      const room = level * ROOM_LIT;
      const lamp = field.l[i];
      const L = 1 - (1 - room) * (1 - lamp);
      const share = lamp > 0 ? lamp / (room + lamp) : 0;
      const tr = lr * (1 - share * 0.35) + 255 * field.tr[i] * share * 0.35;
      const tg = lg * (1 - share * 0.35) + 255 * field.tg[i] * share * 0.35;
      const tb = lb * (1 - share * 0.35) + 255 * field.tb[i] * share * 0.35;
      out[i * 4] = Math.min(255, dr + (tr - dr) * L);
      out[i * 4 + 1] = Math.min(255, dg + (tg - dg) * L);
      out[i * 4 + 2] = Math.min(255, db + (tb - db) * L);
      out[i * 4 + 3] = 255;
    }
  }
  return out;
}

class LightCache {
  key = null;
  value = null;
  builds = 0;
  reset() {
    this.key = null;
    this.value = null;
  }
  get(key, build) {
    if (this.key === key && this.value !== null)
      return this.value;
    this.key = key;
    this.value = build();
    this.builds += 1;
    return this.value;
  }
}

// @plugin/editor/format.ts
function formatDuration(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60)
    return `${seconds} сек`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60)
    return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return minutes % 60 ? `${hours} ч ${minutes % 60} мин` : `${hours} ч`;
  return `${Math.floor(hours / 24)} д`;
}
function plural(n, one, few, many) {
  const d = n % 10;
  const h = n % 100;
  if (d === 1 && h !== 11)
    return one;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14))
    return few;
  return many;
}
function employees(n) {
  return `${n} ${plural(n, "сотрудник", "сотрудника", "сотрудников")}`;
}
function trainees(n) {
  return `${n} ${plural(n, "стажёр", "стажёра", "стажёров")}`;
}
function working(n) {
  const tail = n % 10 === 1 && n % 100 !== 11 ? "работает" : "работают";
  return `${n} ${tail}`;
}

// @plugin/editor/palette.ts
var BASE_PALETTE = {
  void: "#16131f",
  ink: "#1b1624",
  wallCap: "#2f2942",
  wallCapEdge: "#463d5e",
  wallFace: "#d9cdb8",
  wallFaceShade: "#c4b69e",
  wallFaceDark: "#ab9c84",
  wallBase: "#6e5d4e",
  wallBaseDark: "#54463a",
  doorFrame: "#5a3d2a",
  doorFrameHi: "#7b5639",
  ownerDoor: "#7a2e36",
  gold: "#e7b74a",
  goldDark: "#b0842c",
  wood: "#b07a4e",
  woodAlt: "#a26f46",
  woodSeam: "#87593a",
  woodHi: "#c08b5d",
  parquet: "#c9a272",
  parquetAlt: "#b78f60",
  parquetSeam: "#97734b",
  carpetRed: "#8f3d48",
  carpetRedAlt: "#843743",
  carpetRedHi: "#a14d57",
  carpetBlue: "#3e5d8c",
  carpetBlueAlt: "#38557f",
  carpetBlueHi: "#4b6c9e",
  carpetGreen: "#47705f",
  carpetGreenAlt: "#406756",
  carpetGreenHi: "#527d6b",
  tile: "#e4dfd3",
  tileAlt: "#d2cabb",
  tileSeam: "#bab09e",
  concrete: "#8e909b",
  concreteAlt: "#878994",
  concreteSeam: "#777985",
  concreteDot: "#9b9da7",
  marble: "#ece8e0",
  marbleAlt: "#dfd9cd",
  marbleSeam: "#c8c0b0",
  marbleVein: "#b9b4c4",
  raised: "#aeb4bf",
  raisedAlt: "#a3a9b5",
  raisedSeam: "#7f8693",
  raisedHole: "#6c7380",
  wallNavy: "#3c4f78",
  wallNavyShade: "#33436a",
  wallNavyDark: "#283656",
  wallRose: "#e6bcc0",
  wallRoseShade: "#d6a8ad",
  wallRoseDark: "#c39297",
  wallSage: "#b9cfae",
  wallSageShade: "#a7bf9b",
  wallSageDark: "#92aa86",
  wallStripe: "#e9d9a8",
  wallStripeAlt: "#c98f6a",
  wallStripeDark: "#a9724f",
  wallBare: "#b9b5ad",
  wallBarePatch: "#d3cfc6",
  wallBareDark: "#9b968d",
  tape: "#5a8ad6",
  deskTop: "#cf955a",
  deskTopHi: "#e0aa6f",
  deskFront: "#a06a3a",
  deskDark: "#7c4f2b",
  deskLeg: "#5d3b21",
  darkWood: "#6b4429",
  darkWoodHi: "#865a39",
  darkWoodLo: "#4e3020",
  metal: "#50566a",
  metalHi: "#717892",
  metalLo: "#33374a",
  plastic: "#e8e4dc",
  plasticLo: "#c9c3b8",
  screenOff: "#202634",
  screenOn: "#163d38",
  screenLine: "#49e0a8",
  screenLineDim: "#2b9d78",
  screenWait: "#3b2f10",
  screenBlock: "#3d1418",
  keyboard: "#cfd3dc",
  keyboardLo: "#a4aab6",
  chair: "#3a3f55",
  chairHi: "#4d5470",
  chairLo: "#2a2e3f",
  leather: "#7c2f2a",
  leatherHi: "#9a3f37",
  leatherLo: "#5c211e",
  sofa: "#5a7cc0",
  sofaHi: "#7194d6",
  sofaLo: "#45619c",
  cushion: "#e6c36a",
  leaf: "#4e9a54",
  leafHi: "#71c062",
  leafLo: "#346b3d",
  pot: "#bd6a43",
  potLo: "#8f4b2e",
  white: "#f4efe6",
  paper: "#fbf7ee",
  paperLine: "#c9c1b2",
  steel: "#b9bec8",
  steelLo: "#8f95a1",
  burner: "#2a2a33",
  flame: "#e86a3a",
  water: "#8fd0ef",
  waterHi: "#c4ebfa",
  coffee: "#5b3824",
  glass: "#8fc7e8",
  glassHi: "#d4eefa",
  sky: "#a9d8f2",
  frame: "#efe5d1",
  frameLo: "#cbbd9f",
  board: "#f6f6f2",
  markerRed: "#d9534f",
  markerBlue: "#3e6fc4",
  markerGreen: "#3a9a5b",
  books: ["#c4524d", "#4f7fbd", "#8fb85a", "#efbf4e", "#8a68a6", "#d98a45"],
  rugRed: "#b4505a",
  rugCream: "#e8d9b5",
  rugBlue: "#46679b",
  rack: "#2b2f3d",
  rackLo: "#1c1f29",
  rackHi: "#454b5e",
  ledGreen: "#5df08a",
  ledAmber: "#ffb341",
  ledBlue: "#5cb4ff",
  cardboard: "#c99a5e",
  cardboardLo: "#a77b45",
  cardboardTape: "#e3c48a",
  aquaWater: "#4f9fd0",
  aquaWaterLo: "#3d84b4",
  sand: "#e2cf96",
  fishOrange: "#ff8a3a",
  fishYellow: "#ffd84a",
  steam: "#eef1f6",
  cork: "#c18a52",
  corkLo: "#a5733f",
  noteYellow: "#ffe27a",
  noteGreen: "#9fe3a6",
  mirrorGlass: "#cfe6ef",
  flowerPink: "#ef7fb0",
  flowerRed: "#e2475a",
  catFur: "#e89a4a",
  catFurLo: "#c2742c",
  catNose: "#f2a0a8",
  petBed: "#7d5ab0",
  petBedHi: "#9a78cc",
  shoe: "#2a2228",
  eye: "#231a20",
  mouth: "#9a5548",
  bubble: "#fdf8ec",
  working: "#49e0a8",
  waiting: "#ffc531",
  blocked: "#ff5a5a",
  done: "#8fa8d8",
  idle: "#8d92a8",
  needsYou: "#ff8c3a",
  needsYouLo: "#c4621d",
  mailHandoff: "#5b8def",
  mailQuestion: "#ffc531",
  mailStatus: "#49e0a8",
  mailDone: "#b18cf2",
  mailEscalation: "#ff5a5a",
  mailOther: "#c9ced8",
  envelope: "#fbf7ee",
  lampShade: "#e9dcbc",
  lampLit: "#ffe39a",
  lampBulb: "#fff8dc",
  lampPole: "#4a4048",
  lampBrass: "#c79a4a",
  bankerGreen: "#2f7a4a",
  candle: "#f2e9d6",
  candleLo: "#d2c3a6",
  flameTip: "#ff8a2a",
  flameCore: "#ffe9a0",
  wick: "#3a2a20",
  neonA: "#ff6fc8",
  neonB: "#5ff0ff",
  neonOff: "#5a4a58",
  garlandWire: "#3a3236",
  garlandWarm: "#ffcf70",
  garlandOff: "#8a7a62",
  codeA: "#8fd0ff",
  codeB: "#ffd36b",
  codeC: "#c792ea",
  logBg: "#08110c",
  logOk: "#7dffa0",
  logWarn: "#ffcf5a",
  logErr: "#ff6b6b",
  chartBg: "#0f1830",
  chartBar: "#5df08a",
  chartLine: "#ffd36b",
  chatBg: "#e9edf6",
  chatMe: "#5cb4ff",
  chatThem: "#b8bed0",
  saverBg: "#05060c",
  saverStar: "#e8ecff",
  microwave: "#d8d4cc",
  microwaveLo: "#a49f96",
  microwaveGlass: "#2a2a30",
  microwaveLit: "#ffd56a",
  microwavePlate: "#fff3c4",
  fridgeLit: "#eaf6ff",
  fridgeShelf: "#a9c8de",
  moon: "#ffe6a8",
  star: "#f4f0d8",
  cityDark: "#070a1e",
  cityLight: "#ffd36b",
  moonLo: "#d9b870",
  tag: "#15121e",
  tagText: "#f5f1ff",
  labelText: "#fff3d6",
  labelBack: "#2a2238"
};
var P = { ...BASE_PALETTE };
function setPalette(...overrides) {
  Object.assign(P, BASE_PALETTE, ...overrides);
}
var SKINS = ["#f2c196", "#e2a878", "#c98b5d", "#f6d3b2", "#a8704a", "#8a5a3a"];
var HAIRS = ["#2a1a10", "#6b3a1c", "#d8b25a", "#1c1c24", "#a0422a", "#8c8c99", "#5b3b7a"];
var SHIRTS = [
  ["#4c7df0", "#355cb8"],
  ["#e0685c", "#ad463d"],
  ["#9b6be0", "#7249b0"],
  ["#3fb6c9", "#2a8696"],
  ["#e39a3b", "#b27222"],
  ["#5cbf6a", "#3f8f4b"],
  ["#e5e1d8", "#bdb7aa"],
  ["#d6578f", "#a83f6c"]
];
var PANTS = ["#3b3f5c", "#2f3a4f", "#4d3b2e", "#2b2b33", "#515b73"];

// @plugin/editor/agents.ts
var COLOR2 = /^#[0-9a-f]{6}$/i;
var ID3 = /^[a-z0-9][a-z0-9-]*$/;
var isObj3 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var NEUTRAL_ICON = {
  id: "neutral",
  label: "агент",
  aliases: [],
  legend: { a: "#8a90a0", b: "#c9cdd8", k: "#1b1624" },
  rows: [".........", "..aaaaa..", ".abbbbba.", ".abkbkba.", ".abbbbba.", ".abkkkba.", ".abbbbba.", "..aaaaa..", "........."]
};
var current = { icons: [], neutral: NEUTRAL_ICON };
function parseIcon(raw, at, field) {
  if (!isObj3(raw)) {
    at(field, "ожидается объект");
    return null;
  }
  const id = typeof raw.id === "string" && ID3.test(raw.id) ? raw.id : null;
  if (!id)
    at(`${field}.id`, "латиница в нижнем регистре, цифры и «-»");
  const label = typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : id ?? "";
  const aliases = Array.isArray(raw.aliases) ? raw.aliases.filter((a) => typeof a === "string" && ID3.test(a)) : [];
  const legend = {};
  for (const [ch, c] of Object.entries(isObj3(raw.legend) ? raw.legend : {})) {
    if ([...ch].length !== 1 || ch === ".")
      at(`${field}.legend.${ch}`, "ключ — один символ, кроме «.»");
    else if (typeof c === "string" && COLOR2.test(c))
      legend[ch] = c;
    else
      at(`${field}.legend.${ch}`, `${JSON.stringify(c)} — ожидается "#rrggbb"`);
  }
  const rows = Array.isArray(raw.rows) ? raw.rows : [];
  if (rows.length !== 9 || !rows.every((r) => typeof r === "string" && [...r].length === 9)) {
    at(`${field}.rows`, "ожидается 9 строк по 9 символов");
    return null;
  }
  for (const r of rows)
    for (const ch of r)
      if (ch !== "." && !(ch in legend)) {
        at(`${field}.rows`, `символ «${ch}» не описан в legend`);
        return null;
      }
  return id ? { id, label, aliases, legend, rows } : null;
}
function parseAgentIcons(raw, file = "agents.json") {
  const errors = [];
  const at = (field, message) => errors.push(`${file}: ${field}: ${message}`);
  if (!isObj3(raw) || !Array.isArray(raw.agents))
    return { set: { icons: [], neutral: NEUTRAL_ICON }, errors: [`${file}: ожидается { "agents": [...] }`] };
  const icons = raw.agents.flatMap((a, i) => {
    const icon = parseIcon(a, at, `agents[${i}]`);
    return icon ? [icon] : [];
  });
  const neutral = raw.neutral === undefined ? NEUTRAL_ICON : parseIcon(raw.neutral, at, "neutral") ?? NEUTRAL_ICON;
  return { set: { icons, neutral }, errors };
}
function setAgentIcons(set) {
  current = set;
}
function iconFor(kind, set = current) {
  if (typeof kind !== "string")
    return set.neutral;
  const k = kind.trim().toLowerCase();
  if (!k)
    return set.neutral;
  return set.icons.find((i) => i.id === k || i.aliases.includes(k)) ?? set.icons.find((i) => k.startsWith(`${i.id}-`) || k.startsWith(`${i.id}/`) || i.aliases.some((a) => k.startsWith(`${a}-`) || k.startsWith(`${a}/`))) ?? set.neutral;
}
var NO_AGENT = new Set(["нет данных", "—", "-", "нет"]);

// @plugin/editor/characters.ts
var HEAD = { x: 2, y: 0, w: 12, h: 12 };
var MINI = { x: 0, y: 0, w: 10, h: 7 };
var FIGURE = { w: 16, h: 26 };
var HEAD_VIEWS = ["front", "back", "side"];
var TAIL_VIEWS = ["front", "back", "side"];
var BODY_PARTS = ["hands", "shirt", "shade", "pants", "shoes"];
var LOOK_COLORS = ["skin", "hair", "shirt", "shade", "pants"];
var COLOR3 = /^#[0-9a-f]{6}$/i;
var ID4 = /^[a-z0-9][a-z0-9-]*$/;
var isObj4 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function legendError(value, coatNames) {
  if (typeof value !== "string")
    return "ожидается строка";
  if (COLOR3.test(value))
    return null;
  if (value.startsWith("@"))
    return value.slice(1) in BASE_PALETTE && value !== "@books" ? null : `${value}: нет такого цвета в палитре`;
  if (value.startsWith("$"))
    return coatNames.has(value.slice(1)) ? null : `${value}: этого цвета нет в окрасах (coats[].colors)`;
  if (value.startsWith("%"))
    return LOOK_COLORS.includes(value.slice(1)) ? null : `${value}: есть только ${LOOK_COLORS.map((c) => "%" + c).join(", ")}`;
  return `${JSON.stringify(value)} — ожидается "#rrggbb", "@цветПалитры", "$цветОкраса" или "%цветВнешности"`;
}
function parsePart(raw, fixed, legend, at, field) {
  const rows = fixed ? raw : isObj4(raw) ? raw.rows : undefined;
  if (!fixed && !isObj4(raw)) {
    at(field, 'ожидается объект { "x", "y", "rows" }');
    return;
  }
  if (!Array.isArray(rows) || rows.length === 0 || rows.some((r) => typeof r !== "string")) {
    at(field, fixed ? `ожидается ${fixed.h} строк по ${fixed.w} символов` : "rows: ожидается массив строк");
    return;
  }
  const w = [...rows[0]].length;
  const h = rows.length;
  const x = fixed ? fixed.x : raw.x;
  const y = fixed ? fixed.y : raw.y;
  if (fixed && (w !== fixed.w || h !== fixed.h)) {
    at(field, `ожидается ${fixed.h} строк по ${fixed.w} символов, а не ${h} × ${w}`);
    return;
  }
  if (typeof x !== "number" || typeof y !== "number" || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x + w > FIGURE.w || y + h > FIGURE.h) {
    at(field, `x, y — целые; часть должна помещаться в фигуру ${FIGURE.w} × ${FIGURE.h}`);
    return;
  }
  let ok = true;
  rows.forEach((row, i) => {
    if (!ok)
      return;
    if ([...row].length !== w) {
      at(`${field}[${i}]`, `все строки одной длины (${w})`);
      ok = false;
      return;
    }
    for (const ch of row) {
      if (ch !== "." && ch !== " " && !(ch in legend)) {
        at(`${field}[${i}]`, `символ «${ch}» не описан в legend`);
        ok = false;
        return;
      }
    }
  });
  return ok ? { x, y, w, h, rows } : undefined;
}
function parseCharacters(raw, pack, file) {
  const errors = [];
  const characters = [];
  if (raw === undefined)
    return { characters, errors };
  if (!Array.isArray(raw))
    return { characters, errors: [`${file}: characters: ожидается массив`] };
  const seen = new Set;
  raw.forEach((entry, i) => {
    const field = `characters[${i}]`;
    const before = errors.length;
    const at = (f, m) => errors.push(`${file}: ${field}${f ? "." + f : ""}: ${m}`);
    if (!isObj4(entry))
      return at("", "ожидается объект");
    const id = typeof entry.id === "string" && ID4.test(entry.id) ? entry.id : (at("id", "латиница в нижнем регистре, цифры и «-»"), "");
    if (id && seen.has(id))
      at("id", `«${id}» уже есть в этом пакете`);
    const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : (at("name", "нужно название"), "");
    const group = typeof entry.group === "string" && entry.group.trim() ? entry.group.trim() : "Персонажи";
    const coats = [];
    if (!Array.isArray(entry.coats) || entry.coats.length < 1 || entry.coats.length > 6)
      at("coats", "от 1 до 6 окрасов");
    else {
      const ids = new Set;
      entry.coats.forEach((c, j) => {
        if (!isObj4(c) || typeof c.id !== "string" || !ID4.test(c.id) || ids.has(c.id) || typeof c.name !== "string" || !c.name.trim() || !isObj4(c.colors)) {
          return at(`coats[${j}]`, 'ожидается { "id", "name", "colors": { "<имя>": "#rrggbb" } } с разными id');
        }
        const colors = {};
        for (const [k, v] of Object.entries(c.colors)) {
          if (typeof v === "string" && COLOR3.test(v))
            colors[k] = v;
          else
            at(`coats[${j}].colors.${k}`, `${JSON.stringify(v)} — ожидается "#rrggbb"`);
        }
        ids.add(c.id);
        coats.push({ id: c.id, name: c.name.trim(), colors });
      });
      const names = new Set(Object.keys(coats[0]?.colors ?? {}));
      for (const c of coats) {
        const own = Object.keys(c.colors);
        if (own.length !== names.size || own.some((k) => !names.has(k)))
          at(`coats.${c.id}`, "у всех окрасов одни и те же цвета");
      }
    }
    const coatNames = new Set(Object.keys(coats[0]?.colors ?? {}));
    const legend = {};
    if (!isObj4(entry.legend))
      at("legend", 'ожидается объект { "a": "#rrggbb" | "@палитра" | "$окрас" | "%внешность" }');
    else {
      for (const [ch, value] of Object.entries(entry.legend)) {
        const problem = [...ch].length !== 1 || ch === "." || ch === " " ? "ключ — один символ, кроме «.» и пробела" : legendError(value, coatNames);
        if (problem)
          at(`legend.${ch}`, problem);
        else
          legend[ch] = value;
      }
    }
    const body = {};
    if (entry.body !== undefined) {
      if (!isObj4(entry.body))
        at("body", `ожидается объект { ${BODY_PARTS.join(", ")} }`);
      else {
        for (const [k, v] of Object.entries(entry.body)) {
          const problem = BODY_PARTS.includes(k) ? legendError(v, coatNames) : `нет такой части; есть ${BODY_PARTS.join(", ")}`;
          if (problem)
            at(`body.${k}`, problem);
          else
            body[k] = v;
        }
      }
    }
    if (errors.length > before)
      return;
    const head = {};
    if (!isObj4(entry.head))
      at("head", 'ожидается { "front", "back", "side" } (и по желанию "sleep")');
    else {
      for (const view of [...HEAD_VIEWS, "sleep"]) {
        if (entry.head[view] === undefined) {
          if (view !== "sleep")
            at(`head.${view}`, `нужна голова «${view}»: ${HEAD.h} строк по ${HEAD.w} символов`);
          continue;
        }
        const part = parsePart(entry.head[view], HEAD, legend, at, `head.${view}`);
        if (part)
          head[view] = part;
      }
    }
    const mini = entry.mini === undefined ? (at("mini", `нужна голова стажёра: ${MINI.h} строк по ${MINI.w} символов`), undefined) : parsePart(entry.mini, MINI, legend, at, "mini");
    const tail = {};
    if (entry.tail !== undefined) {
      if (!isObj4(entry.tail))
        at("tail", 'ожидается { "front", "back", "side" } — любые из них');
      else {
        for (const [view, v] of Object.entries(entry.tail)) {
          if (!TAIL_VIEWS.includes(view))
            at(`tail.${view}`, `есть только ${TAIL_VIEWS.join(", ")}`);
          else {
            const part = parsePart(v, null, legend, at, `tail.${view}`);
            if (part)
              tail[view] = part;
          }
        }
      }
    }
    const chest = entry.chest === undefined ? undefined : parsePart(entry.chest, null, legend, at, "chest");
    if (errors.length > before || !mini)
      return;
    seen.add(id);
    characters.push({ id: `${pack}:${id}`, name, group, pack, coats, legend, body, head, mini, tail, ...chest ? { chest } : {} });
  });
  return { characters, errors };
}
function colorOf(value, dressed, owner) {
  if (value.startsWith("$"))
    return dressed.coat.colors[value.slice(1)] ?? null;
  if (value.startsWith("%"))
    return owner[value.slice(1)] ?? null;
  if (value.startsWith("@"))
    return P[value.slice(1)] ?? null;
  return value;
}
function paintPart(p, part, dressed, owner, dx = 0, dy = 0) {
  part.rows.forEach((row, ry) => {
    let rx = 0;
    for (const ch of row) {
      const value = dressed.skin.legend[ch];
      const color = value ? colorOf(value, dressed, owner) : null;
      if (color)
        p(part.x + rx + dx, part.y + ry + dy, 1, 1, color);
      rx += 1;
    }
  });
}
function ownerColorsUsed(skin) {
  const used = new Set;
  for (const v of [...Object.values(skin.legend), ...Object.values(skin.body)])
    if (v.startsWith("%"))
      used.add(v.slice(1));
  if (!skin.body.hands)
    used.add("skin");
  if (!skin.body.shirt)
    used.add("shirt");
  if (!skin.body.pants)
    used.add("pants");
  return used;
}
function coatOf(skin, id) {
  return skin.coats.find((c) => c.id === id) ?? skin.coats[0];
}

// @plugin/editor/accessories.ts
var ANCHORS = ["head", "face", "neck", "back", "hand"];
var WEAR_VIEWS = ["front", "back", "side", "mini"];
var NO_ACCESSORY = "none";
var BOX = {
  front: { w: 16, h: 26, top: 1 },
  back: { w: 16, h: 26, top: 1 },
  side: { w: 16, h: 26, top: 1 },
  mini: { w: 10, h: 16, top: 0 }
};
var COLOR4 = /^#[0-9a-f]{6}$/i;
var ACCESSORY_ID = /^[a-z0-9][a-z0-9-]*$/;
var isObj5 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function legendError2(value) {
  if (typeof value !== "string")
    return "ожидается строка";
  if (COLOR4.test(value))
    return null;
  if (value.startsWith("@"))
    return value.slice(1) in BASE_PALETTE && value !== "@books" ? null : `${value}: нет такого цвета в палитре`;
  if (value.startsWith("%"))
    return LOOK_COLORS.includes(value.slice(1)) ? null : `${value}: есть только ${LOOK_COLORS.map((c) => "%" + c).join(", ")}`;
  return `${JSON.stringify(value)} — ожидается "#rrggbb", "@цветПалитры" или "%цветВнешности"`;
}
function parsePart2(raw, view, legend, at, field) {
  if (!isObj5(raw))
    return at(field, 'ожидается объект { "x", "y", "rows" }'), undefined;
  const { x, y, rows } = raw;
  if (!Array.isArray(rows) || !rows.length || rows.some((r) => typeof r !== "string"))
    return at(`${field}.rows`, "ожидается массив строк"), undefined;
  const w = [...rows[0]].length;
  if (rows.some((r) => [...r].length !== w))
    return at(`${field}.rows`, `все строки одной длины (${w})`), undefined;
  const box = BOX[view];
  if (typeof x !== "number" || typeof y !== "number" || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x + w > box.w || y + rows.length > box.h) {
    return at(field, `x, y — целые; часть должна помещаться в ${view === "mini" ? "стажёра" : "фигуру"} ${box.w} × ${box.h}`), undefined;
  }
  if (y < box.top)
    return at(`${field}.y`, "не выше строки 1: строка 0 срезается, когда фигура идёт (подпрыгивает на пиксель)"), undefined;
  for (const r of rows)
    for (const ch of r)
      if (ch !== "." && ch !== " " && !(ch in legend))
        return at(`${field}.rows`, `символ «${ch}» не описан в legend`), undefined;
  return { x, y, rows };
}
function parseAccessories(raw, pack, file) {
  const errors = [];
  const accessories = [];
  if (raw === undefined)
    return { accessories, errors };
  const at = (field, message) => errors.push(`${file}: ${field}: ${message}`);
  if (!Array.isArray(raw))
    return at("accessories", "ожидается массив"), { accessories, errors };
  const seen = new Set;
  raw.forEach((entry, i) => {
    const field = `accessories[${i}]`;
    const before = errors.length;
    if (!isObj5(entry))
      return at(field, "ожидается объект");
    const id = typeof entry.id === "string" && ACCESSORY_ID.test(entry.id) && entry.id !== NO_ACCESSORY ? entry.id : (at(`${field}.id`, "латиница в нижнем регистре, цифры и «-» (не «none»)"), "");
    if (id && seen.has(id))
      at(`${field}.id`, `«${id}» уже есть в этом пакете`);
    const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : (at(`${field}.name`, "нужно название"), "");
    const anchor = ANCHORS.includes(entry.anchor) ? entry.anchor : (at(`${field}.anchor`, `${JSON.stringify(entry.anchor)} — ожидается ${ANCHORS.join(", ")}`), "head");
    const legend = {};
    if (!isObj5(entry.legend))
      at(`${field}.legend`, 'ожидается объект { "символ": "цвет" }');
    else
      for (const [ch, value] of Object.entries(entry.legend)) {
        const problem = [...ch].length !== 1 || ch === "." || ch === " " ? "ключ — один символ, кроме «.» и пробела" : legendError2(value);
        if (problem)
          at(`${field}.legend.${ch}`, problem);
        else
          legend[ch] = value;
      }
    const parts = {};
    for (const view of WEAR_VIEWS) {
      if (entry[view] === undefined)
        continue;
      const part = parsePart2(entry[view], view, legend, at, `${field}.${view}`);
      if (part)
        parts[view] = part;
    }
    if (!Object.keys(parts).length && errors.length === before)
      at(field, `нужна хотя бы одна картинка: ${WEAR_VIEWS.join(", ")}`);
    if (errors.length > before)
      return;
    seen.add(id);
    accessories.push({ id, name, pack, anchor, legend, parts });
  });
  return { accessories, errors };
}
var known = new Map;
function setAccessories(list) {
  const next = new Map;
  const errors = [];
  for (const a of list) {
    const before = next.get(a.id);
    if (before)
      errors.push(`skins: аксессуар «${a.id}» из пакета «${a.pack}» уже есть в «${before.pack}»`);
    else
      next.set(a.id, a);
  }
  known = next;
  return errors;
}
function accessoryList() {
  return [...known.values()];
}
function accessoryOf(id) {
  return id && id !== NO_ACCESSORY ? known.get(id) : undefined;
}
function paintWear(p, wear, view, owner) {
  const part = wear.parts[view];
  if (!part)
    return false;
  part.rows.forEach((row, ry) => {
    let rx = 0;
    for (const ch of row) {
      const value = wear.legend[ch];
      const color = !value ? null : value.startsWith("@") ? P[value.slice(1)] ?? null : value.startsWith("%") ? owner[value.slice(1)] ?? null : value;
      if (color)
        p(part.x + rx, part.y + ry, 1, 1, color);
      rx += 1;
    }
  });
  return true;
}

// @plugin/editor/appearance.ts
var HAIR_STYLES = ["короткая", "длинная", "ёжик", "пучок", "под ноль"];
var PLATE_MAX = 16;
var STORAGE_PREFIX = "appearance:";
function hashText(text) {
  let h = 2166136261;
  for (let i = 0;i < text.length; i += 1)
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
function defaultAppearance(key) {
  const h = hashText(key);
  return {
    outfit: h % SHIRTS.length,
    skin: (h >>> 5) % SKINS.length,
    hair: (h >>> 9) % HAIRS.length,
    hairStyle: (h >>> 13) % 3,
    accessory: "none",
    plate: "",
    character: "",
    coat: ""
  };
}
function pantsFor(key) {
  return PANTS[(hashText(key) >>> 17) % PANTS.length];
}
function cleanPlate(text) {
  if (typeof text !== "string")
    return "";
  return [...text.replace(/[\u0000-\u001f\u007f]/g, "").trim()].slice(0, PLATE_MAX).join("");
}
var CHARACTER = /^[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9-]*$/;
var COAT = /^[a-z0-9][a-z0-9-]*$/;
var index = (value, size) => typeof value === "number" && Number.isInteger(value) && value >= 0 && value < size ? value : null;
function parseAppearance(raw, key) {
  const base = defaultAppearance(key);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return base;
  const r = raw;
  return {
    hairStyle: index(r.hairStyle, HAIR_STYLES.length) ?? base.hairStyle,
    hair: index(r.hair, HAIRS.length) ?? base.hair,
    skin: index(r.skin, SKINS.length) ?? base.skin,
    outfit: index(r.outfit, SHIRTS.length) ?? base.outfit,
    accessory: typeof r.accessory === "string" && (r.accessory === NO_ACCESSORY || ACCESSORY_ID.test(r.accessory)) ? r.accessory : base.accessory,
    plate: r.plate === undefined ? base.plate : cleanPlate(r.plate),
    character: typeof r.character === "string" && (r.character === "" || CHARACTER.test(r.character)) ? r.character : base.character,
    coat: typeof r.coat === "string" && (r.coat === "" || COAT.test(r.coat)) ? r.coat : base.coat
  };
}
function serializeAppearance(a) {
  return { v: 1, hairStyle: a.hairStyle, hair: a.hair, skin: a.skin, outfit: a.outfit, accessory: a.accessory, plate: cleanPlate(a.plate), character: a.character, coat: a.coat };
}

class AppearanceStore {
  storage;
  looks = new Map;
  available;
  constructor(storage) {
    this.storage = storage;
    this.available = storage !== null;
  }
  async load() {
    if (!this.storage)
      return;
    try {
      const keys = (await this.storage.keys()).filter((k) => k.startsWith(STORAGE_PREFIX));
      for (const storageKey of keys) {
        const botKey = storageKey.slice(STORAGE_PREFIX.length);
        this.looks.set(botKey, parseAppearance(await this.storage.get(storageKey), botKey));
      }
    } catch {
      this.available = false;
    }
  }
  get(key) {
    return this.looks.get(key) ?? defaultAppearance(key);
  }
  custom(key) {
    return this.looks.has(key);
  }
  async save(key, look) {
    const clean = parseAppearance(serializeAppearance(look), key);
    this.looks.set(key, clean);
    if (!this.storage || !this.available)
      return false;
    try {
      await this.storage.set(STORAGE_PREFIX + key, serializeAppearance(clean));
      return true;
    } catch {
      return false;
    }
  }
  async reset(key) {
    this.looks.delete(key);
    if (!this.storage || !this.available)
      return false;
    try {
      await this.storage.delete(STORAGE_PREFIX + key);
      return true;
    } catch {
      return false;
    }
  }
}

// @plugin/editor/lamps.ts
var T = 16;
function hash(...values) {
  let h = 2166136261;
  for (const v of values) {
    h ^= v;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function floorLamp(p, g, lit, variant) {
  const shade = lit ? g : p;
  const glow = lit ? P.lampLit : P.lampShade;
  p(4, 13, 8, 2, P.lampPole);
  p(5, 12, 6, 1, P.lampPole);
  if (variant === "arc") {
    p(4, -12, 2, 25, P.lampPole);
    p(5, -15, 5, 2, P.lampPole);
    p(9, -14, 2, 3, P.lampPole);
    shade(7, -11, 7, 5, glow);
    shade(8, -12, 5, 1, glow);
    if (lit)
      g(8, -6, 5, 1, P.lampBulb);
    return;
  }
  if (variant === "paper") {
    p(7, 2, 2, 11, P.lampPole);
    shade(4, -10, 8, 12, lit ? P.lampLit : P.paper);
    shade(3, -8, 10, 8, lit ? P.lampLit : P.paper);
    p(4, -6, 8, 1, lit ? P.lampBrass : P.paperLine);
    p(4, -2, 8, 1, lit ? P.lampBrass : P.paperLine);
    if (lit)
      g(6, -7, 4, 4, P.lampBulb);
    return;
  }
  p(7, -5, 2, 18, P.lampPole);
  for (let r = 0;r < 9; r += 1) {
    const w = 8 + Math.floor(r / 2);
    shade(8 - Math.floor(w / 2), -15 + r, w, 1, glow);
  }
  p(4, -6, 8, 1, P.lampBrass);
  if (lit)
    g(5, -5, 6, 1, P.lampBulb);
}
function wallLamp(p, g, lit, variant) {
  const shade = lit ? g : p;
  if (variant === "globe") {
    p(7, 11, 2, 3, P.lampBrass);
    p(5, 13, 6, 1, P.lampBrass);
    shade(5, 4, 6, 7, lit ? P.lampLit : P.lampShade);
    shade(4, 5, 8, 5, lit ? P.lampLit : P.lampShade);
    if (lit)
      g(6, 6, 3, 2, P.lampBulb);
    return;
  }
  if (variant === "bulb") {
    p(8, 1, 1, 6, P.garlandWire);
    p(7, 7, 3, 2, P.lampPole);
    shade(7, 9, 3, 3, lit ? P.lampBulb : P.steel);
    shade(8, 12, 1, 1, lit ? P.lampLit : P.steel);
    return;
  }
  p(7, 10, 2, 3, P.lampBrass);
  p(5, 12, 6, 2, P.lampBrass);
  for (let r = 0;r < 6; r += 1)
    shade(5 - Math.floor(r / 3), 4 + r, 6 + Math.floor(r / 3) * 2, 1, lit ? P.lampLit : P.lampShade);
  if (lit)
    g(5, 10, 6, 1, P.lampBulb);
}
function deskLamp(p, g, lit, variant) {
  if (variant === "arm") {
    p(11, 6, 4, 2, P.lampPole);
    p(13, -5, 1, 11, P.lampPole);
    p(9, -6, 5, 1, P.lampPole);
    p(7, -7, 4, 3, P.lampPole);
    if (lit)
      g(7, -4, 4, 1, P.lampBulb);
    return;
  }
  p(10, 6, 5, 2, P.lampBrass);
  p(12, 0, 1, 6, P.lampBrass);
  (lit ? g : p)(9, -3, 7, 3, P.bankerGreen);
  p(9, -3, 7, 1, P.leafHi);
  if (lit)
    g(10, 0, 5, 1, P.lampBulb);
}
function flame(g, x, top, frame, seed) {
  const v = hash(seed, frame) % 4;
  const sway = v === 3 ? 1 : v === 2 ? -1 : 0;
  const tall = v !== 1;
  g(x + sway, top - (tall ? 3 : 2), 1, tall ? 2 : 1, P.flameTip);
  g(x, top - 1, 1, 1, P.flameCore);
  if (tall)
    g(x + sway, top - 4, 1, 1, P.flameTip);
}
function candles(p, g, lit, frame, variant) {
  if (variant === "jar") {
    p(4, 0, 8, 8, P.glass);
    p(5, 1, 6, 7, P.glassHi);
    p(5, 4, 6, 4, P.candle);
    p(5, 4, 6, 1, P.candleLo);
    p(8, 2, 1, 2, P.wick);
    if (lit) {
      flame(g, 8, 3, frame, 7);
      g(5, 4, 6, 1, P.flameCore);
    }
    return;
  }
  const sticks = [
    [3, 5],
    [7, 8],
    [11, 4]
  ];
  sticks.forEach(([x, h], i) => {
    p(x, 8 - h, 2, h, P.candle);
    p(x + 1, 8 - h, 1, h, P.candleLo);
    p(x, 8 - h - 1, 1, 1, P.wick);
    if (lit)
      flame(g, x, 8 - h - 1, frame, i * 13 + 1);
  });
  p(2, 8, 12, 1, P.lampBrass);
}
function garland(p, g, lit, W, frame, variant) {
  const colors = variant === "rainbow" ? [P.neonA, P.ledAmber, P.ledGreen, P.ledBlue] : [P.garlandWarm];
  for (let x = 0;x < W; x += 1) {
    const sag = Math.round(2 * Math.sin(x / 16 * Math.PI) ** 2);
    p(x, 3 + sag, 1, 1, P.garlandWire);
  }
  for (let x = 2, i = 0;x < W - 1; x += 4, i += 1) {
    const sag = Math.round(2 * Math.sin(x / 16 * Math.PI) ** 2);
    const color = colors[i % colors.length];
    if (!lit) {
      p(x, 4 + sag, 2, 2, P.garlandOff);
      continue;
    }
    const dim = hash(i, Math.floor(frame / 3)) % 7 === 0;
    g(x, 4 + sag, 2, 2, dim ? P.garlandOff : color);
    if (!dim)
      g(x, 6 + sag, 2, 1, color);
  }
}
var NEON_FONT = {
  "2": ["111", "001", "111", "100", "111"],
  "4": ["101", "101", "111", "001", "001"],
  "7": ["111", "001", "010", "010", "010"],
  "/": ["001", "001", "010", "100", "100"]
};
function neonSign(p, g, lit, frame, variant) {
  p(1, 2, 30, 13, P.ink);
  p(1, 2, 30, 1, P.metalLo);
  const blink = lit && hash(Math.floor(frame / 2), 41) % 23 === 0;
  const on = lit && !blink;
  const tube = on ? g : p;
  const a = on ? variant === "247" ? P.neonB : P.neonA : P.neonOff;
  const b = on ? variant === "heart" ? P.neonA : P.neonB : P.neonOff;
  if (variant === "heart") {
    const rows = ["0110110", "1111111", "1111111", "0111110", "0011100", "0001000"];
    rows.forEach((row, y) => [...row].forEach((c, x) => c === "1" && tube(12 + x, 5 + y, 1, 1, a)));
    tube(5, 7, 4, 1, b);
    tube(24, 7, 4, 1, b);
    return;
  }
  if (variant === "247") {
    let x = 4;
    for (const ch of "24/7") {
      NEON_FONT[ch].forEach((row, y) => [...row].forEach((c, dx) => c === "1" && tube(x + dx * 2, 4 + y * 2, 2, 2, ch === "/" ? b : a)));
      x += 7;
    }
    return;
  }
  tube(9, 8, 10, 1, a);
  tube(9, 8, 1, 5, a);
  tube(18, 8, 1, 5, a);
  tube(10, 13, 8, 1, a);
  tube(19, 9, 2, 1, a);
  tube(21, 9, 1, 3, a);
  tube(19, 11, 2, 1, a);
  const s = on ? frame % 2 : 0;
  tube(11 + s, 4, 1, 3, b);
  tube(14 - s, 3, 1, 4, b);
  tube(17 + s, 4, 1, 3, b);
}
function nightLight(p, g, lit, variant) {
  p(5, 12, 6, 3, P.plasticLo);
  p(6, 12, 4, 1, P.plastic);
  const b = lit ? g : p;
  if (variant === "star") {
    b(7, 3, 2, 9, lit ? P.moon : P.moonLo);
    b(4, 6, 8, 2, lit ? P.moon : P.moonLo);
    b(5, 8, 2, 2, lit ? P.moon : P.moonLo);
    b(9, 8, 2, 2, lit ? P.moon : P.moonLo);
    return;
  }
  const rows = ["0111000", "1110000", "1100000", "1100000", "1110000", "0111100", "0011110"];
  rows.forEach((row, y) => [...row].forEach((c, x) => c === "1" && b(5 + x, 4 + y, 1, 1, lit ? P.moon : P.moonLo)));
}
function microwave(p, g, active, frame) {
  const j = active && frame % 2 ? 1 : 0;
  p(1 + j, -12, 14, 13, P.microwaveLo);
  p(2 + j, -11, 12, 11, P.microwave);
  p(2 + j, -11, 12, 1, P.white);
  p(3 + j, -10, 8, 8, P.microwaveGlass);
  p(12 + j, -10, 1, 8, P.microwaveLo);
  p(12 + j, -4, 1, 1, P.metal);
  if (active) {
    g(3 + j, -10, 8, 8, P.microwaveLit);
    const t = frame % 4;
    const plate = [
      [5, -5],
      [6, -5],
      [7, -5],
      [6, -6]
    ];
    const [px, py] = plate[t];
    g(4 + j, -4, 6, 1, P.microwavePlate);
    g(px + j, py, 2, 2, P.flameTip);
    g(12 + j, -9, 1, 1, P.logOk);
    if (frame % 2) {
      g(4, -15, 2, 1, P.microwaveLit);
      g(9, -16, 2, 1, P.microwaveLit);
    } else {
      g(6, -16, 2, 1, P.microwaveLit);
      g(11, -15, 2, 1, P.microwaveLit);
    }
  } else {
    p(4 + j, -9, 2, 1, P.glass);
    p(12 + j, -9, 1, 1, P.metalLo);
  }
}
function fridgeOpen(p, g) {
  p(1, -16, 14, 31, P.steel);
  g(2, -15, 11, 28, P.fridgeLit);
  for (const y of [-9, -2, 5])
    g(2, y, 11, 1, P.fridgeShelf);
  g(3, -13, 3, 4, P.markerRed);
  g(7, -12, 2, 3, P.leafHi);
  g(4, -6, 4, 4, P.gold);
  g(9, -5, 3, 3, P.white);
  g(3, 1, 5, 4, P.markerBlue);
  p(13, -16, 3, 31, P.plastic);
  p(15, -15, 1, 29, P.plasticLo);
}
function screenRects(item) {
  const W = item.w * T;
  if (item.facing === "down") {
    const lx = Math.floor(W / 2) - 6;
    return [{ x: lx + 4, y: 0, w: 4, h: 3, lid: true }];
  }
  if (item.variant === "multi") {
    return [
      { x: 1, y: -8, w: 8, h: 7 },
      { x: W - 9, y: -8, w: 8, h: 7 },
      { x: 12, y: -19, w: 8, h: 3 }
    ];
  }
  return [{ x: 1, y: -10, w: 9, h: 9 }];
}
var SCREEN_FRAMES = 48;
function drawScreen(g, kind, w, h, frame, lid = false) {
  const f = frame % SCREEN_FRAMES;
  if (lid) {
    const color = kind === "logs" ? P.logOk : kind === "chart" ? P.chartBar : kind === "chat" ? P.chatMe : kind.startsWith("saver") ? P.saverStar : P.codeA;
    if (kind === "off")
      return;
    g(1, 0, 2, 1, color);
    g(1, 1, 2, 2, color);
    return;
  }
  switch (kind) {
    case "off":
      return;
    case "code": {
      g(0, 0, w, h, P.screenOn);
      const step = Math.floor(f / 2);
      for (let r = 0;r * 2 < h - 1; r += 1) {
        const line = step + r;
        const indent = hash(line, 3) % 3 * 2;
        const len = 2 + hash(line, 5) % Math.max(2, w - indent - 3);
        const color = [P.screenLine, P.codeA, P.codeB, P.codeC, P.screenLineDim][hash(line, 9) % 5];
        g(1 + indent, 1 + r * 2, Math.min(len, w - 2 - indent), 1, color);
      }
      if (f % 4 < 2)
        g(w - 3, h - 2, 1, 1, P.white);
      return;
    }
    case "logs": {
      g(0, 0, w, h, P.logBg);
      for (let r = 0;r < h; r += 1) {
        const line = f + r;
        const v = hash(line, 17) % 12;
        const color = v === 0 ? P.logErr : v < 3 ? P.logWarn : P.logOk;
        g(1, r, 1, 1, color);
        if (r % 1 === 0)
          g(3, r, Math.min(w - 4, 2 + hash(line, 23) % (w - 3)), 1, v === 0 ? P.logErr : P.screenLineDim);
      }
      return;
    }
    case "chart": {
      g(0, 0, w, h, P.chartBg);
      const bars = Math.max(3, Math.floor((w - 1) / 2));
      const t = Math.floor(f / 3);
      for (let i = 0;i < bars; i += 1) {
        const span = Math.max(1, h - 2);
        const v = 1 + (hash(i, t >> 2) % span + i) % span;
        const grow = i === bars - 1 ? Math.min(v, 1 + t % 4) : v;
        g(1 + i * 2, h - 1 - grow, 1, grow, P.chartBar);
      }
      g(1, h - 1, w - 2, 1, P.chartLine);
      return;
    }
    case "chat": {
      g(0, 0, w, h, P.chatBg);
      const shift = Math.floor(f / 4);
      for (let r = 0;r * 3 < h + 3; r += 1) {
        const msg = shift + r;
        const mine = hash(msg, 2) % 2 === 0;
        const len = 3 + hash(msg, 11) % Math.max(2, w - 6);
        const y = h - 2 - r * 3 + (f % 4 > 2 ? -1 : 0);
        if (y < 0)
          continue;
        g(mine ? w - 1 - len : 1, y, len, 2, mine ? P.chatMe : P.chatThem);
      }
      return;
    }
    case "saver-logo": {
      g(0, 0, w, h, P.saverBg);
      const lw = 3;
      const lh = 2;
      const spanX = Math.max(1, w - lw);
      const spanY = Math.max(1, h - lh);
      const bounce = (t, span) => {
        const m = t % (span * 2);
        return m < span ? m : span * 2 - m;
      };
      const x = bounce(f, spanX);
      const y = bounce(f + 2, spanY);
      const colors = [P.codeA, P.chartBar, P.neonA, P.codeB];
      g(x, y, lw, lh, colors[Math.floor(f / spanX) % colors.length]);
      return;
    }
    case "saver-stars": {
      g(0, 0, w, h, P.saverBg);
      const cx = Math.floor(w / 2);
      const cy = Math.floor(h / 2);
      for (let s = 0;s < 5; s += 1) {
        const life = 6;
        const t = (f + s * 3) % life;
        const ang = hash(s, Math.floor((f + s * 3) / life)) % 8 * (Math.PI / 4);
        const x = Math.round(cx + Math.cos(ang) * t * (w / 10));
        const y = Math.round(cy + Math.sin(ang) * t * (h / 10));
        if (x >= 0 && x < w && y >= 0 && y < h)
          g(x, y, 1, 1, t > 3 ? P.white : P.saverStar);
      }
      return;
    }
  }
}

// @plugin/editor/art.ts
var T2 = 16;
var FURNITURE_HEADROOM = 20;
var CHAR_W = 16;
var CHAR_H = 26;
function hash2(...values) {
  let h = 2166136261;
  for (const value of values)
    h = Math.imul(h ^ (value | 0), 16777619);
  h ^= h >>> 13;
  return Math.imul(h, 2246822507) >>> 0;
}
function drawFloor(p, kind, tx, ty) {
  switch (kind) {
    case "wood":
      return planks(p, tx, ty, P.wood, P.woodAlt, P.woodSeam, P.woodHi);
    case "parquet":
      return parquet(p, tx, ty);
    case "carpet-red":
      return carpet(p, tx, ty, P.carpetRed, P.carpetRedAlt, P.carpetRedHi);
    case "carpet-blue":
      return carpet(p, tx, ty, P.carpetBlue, P.carpetBlueAlt, P.carpetBlueHi);
    case "carpet-green":
      return carpet(p, tx, ty, P.carpetGreen, P.carpetGreenAlt, P.carpetGreenHi);
    case "tile":
      return tiles(p, tx, ty);
    case "concrete":
      return concrete(p, tx, ty);
    case "marble":
      return marble(p, tx, ty);
    case "raised":
      return raised(p, tx, ty);
  }
}
function marble(p, tx, ty) {
  p(0, 0, 16, 16, (tx + ty) % 2 === 0 ? P.marble : P.marbleAlt);
  p(15, 0, 1, 16, P.marbleSeam);
  p(0, 15, 16, 1, P.marbleSeam);
  const h = hash2(tx, ty, 5);
  if (h % 4 !== 0)
    return;
  let x = 2 + (h >>> 3) % 6;
  for (let y = 2;y < 14; y += 1) {
    if (hash2(tx, ty, y) % 2 === 0)
      x += 1;
    if (x < 14)
      p(x, y, 1, 1, P.marbleVein);
  }
}
function raised(p, tx, ty) {
  p(0, 0, 16, 16, P.raised);
  p(0, 0, 16, 1, P.raisedAlt);
  p(15, 0, 1, 16, P.raisedSeam);
  p(0, 15, 16, 1, P.raisedSeam);
  if (hash2(tx, ty, 11) % 4 === 0) {
    for (let y = 3;y < 13; y += 3)
      for (let x = 3;x < 13; x += 3)
        p(x, y, 2, 2, P.raisedHole);
  } else {
    p(2, 2, 1, 1, P.raisedSeam);
    p(12, 12, 1, 1, P.raisedSeam);
  }
}
function planks(p, tx, ty, a, b, seam, hi) {
  for (let r = 0;r < 4; r += 1) {
    const row = ty * 4 + r;
    const shift = row * 7 % 16;
    const cut = (16 - shift) % 16;
    const left = hash2(tx, row) % 2 === 0 ? a : b;
    const right = hash2(tx + 1, row) % 2 === 0 ? a : b;
    p(0, r * 4, 16, 4, left);
    if (cut > 0)
      p(cut, r * 4, 16 - cut, 4, right);
    p(0, r * 4 + 3, 16, 1, seam);
    if (cut > 0)
      p(cut, r * 4, 1, 3, seam);
    if (hash2(tx, row, 3) % 3 === 0)
      p(hash2(tx, row, 9) % 10 + 2, r * 4 + 1, 3, 1, hi);
  }
}
function parquet(p, tx, ty) {
  for (let by = 0;by < 2; by += 1) {
    for (let bx = 0;bx < 2; bx += 1) {
      const x = bx * 8;
      const y = by * 8;
      const across = (tx * 2 + bx + ty * 2 + by) % 2 === 0;
      p(x, y, 8, 8, P.parquet);
      for (let i = 0;i < 4; i += 1) {
        const color = i % 2 === 0 ? P.parquet : P.parquetAlt;
        if (across)
          p(x, y + i * 2, 8, 2, color);
        else
          p(x + i * 2, y, 2, 8, color);
      }
      if (across)
        p(x, y + 7, 8, 1, P.parquetSeam);
      else
        p(x + 7, y, 1, 8, P.parquetSeam);
    }
  }
}
function carpet(p, tx, ty, base, alt, hi) {
  p(0, 0, 16, 16, base);
  for (let y = 0;y < 16; y += 2) {
    for (let x = y / 2 % 2 === 0 ? 0 : 2;x < 16; x += 4) {
      const gx = tx * 16 + x;
      const gy = ty * 16 + y;
      p(x, y, 1, 1, hash2(gx, gy) % 5 === 0 ? hi : alt);
    }
  }
}
function tiles(p, tx, ty) {
  for (let by = 0;by < 2; by += 1) {
    for (let bx = 0;bx < 2; bx += 1) {
      const dark = (tx * 2 + bx + ty * 2 + by) % 2 === 1;
      p(bx * 8, by * 8, 8, 8, dark ? P.tileAlt : P.tile);
      p(bx * 8 + 7, by * 8, 1, 8, P.tileSeam);
      p(bx * 8, by * 8 + 7, 8, 1, P.tileSeam);
    }
  }
}
function concrete(p, tx, ty) {
  p(0, 0, 16, 16, (tx + ty) % 2 === 0 ? P.concrete : P.concreteAlt);
  p(15, 0, 1, 16, P.concreteSeam);
  p(0, 15, 16, 1, P.concreteSeam);
  for (let i = 0;i < 3; i += 1) {
    const h = hash2(tx, ty, i);
    p(h % 14, (h >>> 4) % 14, 1, 1, P.concreteDot);
  }
}
function drawWall(p, face, floorAround, tx, style = "plain") {
  if (face) {
    const [base, shade, dark] = wallColors(style);
    p(0, 0, 16, 4, P.wallCap);
    p(0, 3, 16, 1, P.wallCapEdge);
    p(0, 4, 16, 10, base);
    p(0, 4, 16, 1, shade);
    if (style === "stripes") {
      for (let x = 1;x < 16; x += 4)
        p(x, 5, 2, 8, P.wallStripeAlt);
      p(0, 10, 16, 1, P.wallStripeDark);
    } else if (style === "bare") {
      const h = hash2(tx, 17);
      p(h % 9, 6 + (h >>> 4) % 4, 5, 3, P.wallBarePatch);
      if (h % 3 === 0)
        p(2, 5, 6, 1, P.tape);
    } else if (tx % 2 === 0)
      p(15, 5, 1, 9, shade);
    p(0, 13, 16, 1, dark);
    p(0, 14, 16, 1, P.wallBase);
    p(0, 15, 16, 1, P.wallBaseDark);
    return;
  }
  p(0, 0, 16, 16, P.wallCap);
  if (floorAround.n)
    p(0, 0, 16, 1, P.wallCapEdge);
  if (floorAround.w)
    p(0, 0, 1, 16, P.wallCapEdge);
  if (floorAround.e)
    p(15, 0, 1, 16, P.wallCapEdge);
}
function wallColors(style) {
  switch (style) {
    case "navy":
      return [P.wallNavy, P.wallNavyShade, P.wallNavyDark];
    case "rose":
      return [P.wallRose, P.wallRoseShade, P.wallRoseDark];
    case "sage":
      return [P.wallSage, P.wallSageShade, P.wallSageDark];
    case "stripes":
      return [P.wallStripe, P.wallStripeAlt, P.wallStripeDark];
    case "bare":
      return [P.wallBare, P.wallBareDark, P.wallBareDark];
    default:
      return [P.wallFace, P.wallFaceShade, P.wallFaceDark];
  }
}
function drawDoor(p, orientation, owner) {
  const post = owner ? P.ownerDoor : P.doorFrame;
  const postHi = owner ? P.gold : P.doorFrameHi;
  if (orientation === "h") {
    p(0, 0, 2, 16, post);
    p(14, 0, 2, 16, post);
    p(1, 0, 1, 16, postHi);
    p(14, 0, 1, 16, postHi);
    p(2, 0, 12, 2, P.wallCap);
    p(2, 14, 12, 2, owner ? P.ownerDoor : P.wallBaseDark);
    if (owner)
      p(4, 15, 8, 1, P.gold);
  } else {
    p(0, 0, 16, 2, post);
    p(0, 14, 16, 2, post);
    p(0, 1, 16, 1, postHi);
  }
}
function drawWallItem(p, item, state = {}) {
  const width = item.w * T2;
  switch (item.type) {
    case "wall-lamp":
    case "garland":
    case "neon-sign":
      return drawFurniture(p, { ...item, h: 1, facing: "down" }, state);
    case "window": {
      const g = p;
      const b = state.glowOnly ? () => {} : p;
      b(1, 4, width - 2, 10, P.frame);
      if (state.inside) {
        if (state.glowOnly)
          return;
        const floor = state.beyond ?? P.concrete;
        b(2, 5, width - 4, 8, floor);
        for (let i = 0;i < 4; i += 1)
          b(4 + i, 9 - i, 1, 1, P.glassHi);
        b(width - 9, 11, 3, 1, P.glassHi);
        for (let x = 16;x < width - 1; x += 16)
          b(x - 1, 5, 2, 8, P.frame);
        b(2, 8, width - 4, 1, P.frame);
        b(0, 13, width, 1, P.frameLo);
        return;
      }
      b(2, 5, width - 4, 8, P.sky);
      if (state.night) {
        const view = nightWindow(width, state.seed ?? 0);
        for (const [x, y, h] of view.blocks)
          b(x, y, 1, h, P.cityDark);
        for (const [x, y] of view.stars)
          g(x, y, 1, 1, P.star);
        for (const [x, y] of view.lights)
          g(x, y, 1, 1, P.cityLight);
      } else {
        b(2, 10, width - 4, 3, P.glass);
        b(4, 6, 3, 1, P.glassHi);
        b(5, 7, 1, 1, P.glassHi);
      }
      for (let x = 16;x < width - 1; x += 16)
        b(x - 1, 5, 2, 8, P.frame);
      b(2, 8, width - 4, 1, P.frame);
      b(0, 13, width, 1, P.frameLo);
      return;
    }
    case "whiteboard": {
      p(2, 4, width - 4, 9, P.steelLo);
      p(3, 5, width - 6, 7, P.board);
      if (item.variant === "arch") {
        p(5, 6, 6, 3, P.markerBlue);
        p(6, 7, 4, 1, P.board);
        p(20, 6, 7, 3, P.markerGreen);
        p(21, 7, 5, 1, P.board);
        p(12, 9, 8, 3, P.markerRed);
        p(13, 10, 6, 1, P.board);
        p(11, 7, 9, 1, P.ink);
        p(8, 9, 1, 2, P.ink);
        p(9, 10, 3, 1, P.ink);
        p(23, 9, 1, 2, P.ink);
        p(20, 10, 3, 1, P.ink);
        p(4, 12, width - 8, 1, P.steel);
        return;
      }
      p(5, 6, 8, 1, P.markerBlue);
      p(5, 8, 12, 1, P.markerBlue);
      p(18, 6, 6, 4, P.markerRed);
      p(19, 7, 4, 2, P.board);
      p(7, 10, 6, 1, P.markerGreen);
      p(4, 12, width - 8, 1, P.steel);
      return;
    }
    case "tv": {
      p(2, 4, width - 4, 9, P.metalLo);
      p(3, 5, width - 6, 7, P.screenOff);
      p(4, 6, 4, 1, P.metal);
      p(width / 2 - 2, 13, 4, 1, P.metalLo);
      return;
    }
    case "clock": {
      p(4, 4, 8, 9, P.ink);
      p(3, 5, 10, 7, P.ink);
      p(4, 5, 8, 7, P.white);
      p(5, 4, 6, 9, P.white);
      p(7, 4, 1, 1, P.metal);
      p(7, 12, 1, 1, P.metal);
      p(3, 8, 1, 1, P.metal);
      p(11, 8, 1, 1, P.metal);
      return;
    }
    case "mirror": {
      p(4, 4, 8, 10, P.gold);
      p(3, 5, 10, 8, P.gold);
      p(5, 5, 6, 8, P.mirrorGlass);
      p(4, 6, 8, 6, P.mirrorGlass);
      p(6, 6, 1, 3, P.white);
      p(7, 6, 1, 1, P.white);
      p(5, 13, 6, 1, P.goldDark);
      return;
    }
    case "chart": {
      p(2, 4, width - 4, 10, P.frameLo);
      p(3, 5, width - 6, 8, P.board);
      const bars = [2, 3, 3, 5, 6, 7];
      bars.forEach((hgt, i) => p(6 + i * 4, 12 - hgt, 3, hgt, i === bars.length - 1 ? P.markerGreen : P.markerBlue));
      p(5, 12, width - 10, 1, P.ink);
      p(7, 9, 2, 1, P.markerRed);
      p(9, 8, 4, 1, P.markerRed);
      p(13, 7, 6, 1, P.markerRed);
      p(19, 6, 6, 1, P.markerRed);
      p(24, 5, 2, 1, P.markerRed);
      return;
    }
    case "sign": {
      p(0, 4, width, 10, P.markerRed);
      p(1, 5, width - 2, 8, P.white);
      drawText(p, "СДАЁТСЯ", Math.floor((width - textWidth("СДАЁТСЯ")) / 2), 7, P.markerRed);
      return;
    }
    case "notice-board": {
      p(1, 4, width - 2, 10, P.darkWood);
      p(2, 5, width - 4, 8, P.cork);
      p(3, 11, 2, 1, P.corkLo);
      p(25, 6, 2, 1, P.corkLo);
      p(3, 5, 12, 8, P.noteYellow);
      p(17, 5, 12, 8, P.noteGreen);
      p(8, 5, 2, 1, P.markerRed);
      p(22, 5, 2, 1, P.markerRed);
      return;
    }
    case "picture": {
      p(3, 5, 10, 8, P.darkWood);
      p(4, 6, 8, 6, P.sky);
      p(4, 9, 8, 3, P.leaf);
      p(6, 8, 4, 1, P.leafHi);
      p(9, 7, 2, 1, P.gold);
      return;
    }
    default:
      return;
  }
}
var NOTHING = () => {};
var ANIMATED = new Set(["server-rack", "aquarium", "coffee-machine", "water-cooler", "candles", "garland", "neon-sign", "microwave"]);
function floorTone(kind) {
  switch (kind) {
    case "wood":
      return P.wood;
    case "parquet":
      return P.parquet;
    case "carpet-red":
      return P.carpetRed;
    case "carpet-blue":
      return P.carpetBlue;
    case "carpet-green":
      return P.carpetGreen;
    case "tile":
      return P.tile;
    case "marble":
      return P.marble;
    case "raised":
      return P.raised;
    default:
      return P.concrete;
  }
}
function nightWindow(width, seed) {
  const glass = (x) => x >= 2 && x < width - 2 && x % 16 !== 15 && x % 16 !== 0;
  const blocks = [];
  const lights = [];
  const unlit = [];
  const stars = [];
  for (let x = 2;x < width - 2; x += 1) {
    const h = 1 + hash2(Math.floor(x / 3), 11, width, seed) % 3;
    blocks.push([x, 13 - h, h]);
    if (!glass(x) || h < 2)
      continue;
    if (hash2(x, 5, seed) % 3 === 0)
      lights.push([x, 13 - h + 1]);
    else
      unlit.push([x, 13 - h + 1]);
  }
  for (let x = 3;x < width - 3; x += 1)
    if (glass(x) && hash2(x, 7, width, seed) % 5 === 0)
      stars.push([x, 5 + hash2(x, 3, seed) % 3]);
  return { blocks, lights, unlit, stars };
}
function glows(type, state) {
  if (type === "microwave" || type === "fridge" || type === "coffee-machine")
    return !!state.active;
  return !!state.lit && LIT_TYPES.has(type);
}
var LIT_TYPES = new Set(["floor-lamp", "wall-lamp", "desk-lamp", "candles", "garland", "neon-sign", "night-light", "ceo-desk", "server-rack", "aquarium", "device-stand"]);
function drawFurniture(brush, item, state = {}) {
  const W = item.w * T2;
  const H = item.h * T2;
  const frame = state.frame ?? 0;
  const g = brush;
  const p = state.glowOnly ? NOTHING : brush;
  const lit = !!state.lit;
  switch (item.type) {
    case "desk":
      if (item.facing === "up")
        deskUp(p, W, !!state.screenOn, item.variant, (state.papers ?? 0) > 0);
      else
        deskDown(p, W, !!state.screenOn, item.variant, (state.papers ?? 0) > 0);
      paperStack(p, state.papers ?? 0, W - 10, 8);
      return;
    case "ceo-desk":
      ceoDesk(p);
      if (lit) {
        g(37, 8, 8, 3, P.lampLit);
        g(38, 11, 6, 1, P.lampBulb);
      }
      return;
    case "chair":
      return chair(p, item.facing === "down" ? "down" : "up", false);
    case "armchair":
      return armchair(p);
    case "kitchen-table":
      return table(p, W, H, P.parquet, P.white, P.parquetAlt);
    case "coffee-table":
      return coffeeTable(p, W);
    case "sofa":
      return sofa(p, W);
    case "counter":
      return counter(p, W);
    case "sink":
      counter(p, W);
      p(3, -1, 10, 4, P.steelLo);
      p(4, 0, 8, 2, P.steel);
      p(7, -4, 2, 3, P.steelLo);
      p(7, -4, 4, 1, P.steelLo);
      return;
    case "stove":
      counter(p, W);
      p(1, -2, 14, 6, P.burner);
      p(3, -1, 4, 2, P.metal);
      p(9, -1, 4, 2, P.metal);
      p(4, -1, 2, 1, P.flame);
      p(5, 6, 6, 1, P.steel);
      return;
    case "coffee-machine":
      counter(p, W);
      p(3, -10, 10, 12, P.metalLo);
      p(4, -9, 8, 3, P.metal);
      p(5, -5, 6, 4, P.ink);
      p(6, -3, 4, 3, P.white);
      p(7, -2, 2, 1, P.coffee);
      p(10, -8, 1, 1, P.blocked);
      if (state.active) {
        g(5, -8, 4, 1, P.logOk);
        g(10, -8, 1, 1, P.ledGreen);
        g(5, -5, 6, 1, P.ledAmber);
        g(7, -4, 2, 1 + frame % 2, P.coffee);
        g(6, -3, 4, 1, P.flameCore);
        steam(p, frame + 1);
      }
      steam(p, frame);
      return;
    case "fridge":
      if (state.active)
        return fridgeOpen(p, g);
      p(1, -16, 14, 31, P.steel);
      p(2, -15, 12, 29, P.plastic);
      p(2, -5, 12, 1, P.steelLo);
      p(11, -12, 1, 5, P.steelLo);
      p(11, -2, 1, 7, P.steelLo);
      p(2, 13, 12, 1, P.plasticLo);
      p(4, -13, 3, 2, P.markerRed);
      p(7, -11, 2, 2, P.gold);
      return;
    case "plant":
      return plant(p, false, item.variant);
    case "big-plant":
      return plant(p, true, item.variant);
    case "bookshelf":
      return bookshelf(p, W);
    case "water-cooler":
      p(3, 2, 10, 13, P.plastic);
      p(3, 14, 10, 1, P.plasticLo);
      p(4, 6, 3, 2, P.markerBlue);
      p(9, 6, 3, 2, P.markerRed);
      p(4, -9, 8, 11, P.water);
      p(5, -8, 2, 8, P.waterHi);
      p(5, -10, 6, 1, P.markerBlue);
      gurgle(p, frame);
      return;
    case "printer":
      p(1, 2, 14, 11, P.plasticLo);
      p(1, 2, 14, 2, P.plastic);
      p(3, -1, 10, 4, P.paper);
      p(3, 8, 10, 2, P.metalLo);
      p(11, 5, 2, 1, P.working);
      p(1, 13, 14, 2, P.metal);
      return;
    case "rug":
      return rug(p, W, H, item.variant);
    case "loveseat":
      return loveseat(p, W);
    case "server-rack":
      return serverRack(p, lit ? g : p, frame);
    case "trophy":
      return trophy(p);
    case "flowers":
      return flowers(p);
    case "boxes":
      return boxes(p);
    case "ladder":
      return ladder(p);
    case "paint":
      return paint(p);
    case "aquarium":
      return aquarium(p, lit ? g : p, W, frame);
    case "floor-lamp":
      return floorLamp(p, g, lit, item.variant);
    case "wall-lamp":
      return wallLamp(p, g, lit, item.variant);
    case "desk-lamp":
      return deskLamp(p, g, lit, item.variant);
    case "candles":
      return candles(p, g, lit, frame, item.variant);
    case "garland":
      return garland(p, g, lit, W, frame, item.variant);
    case "neon-sign":
      return neonSign(p, g, lit, frame, item.variant);
    case "night-light":
      return nightLight(p, g, lit, item.variant);
    case "microwave":
      counter(p, W);
      return microwave(p, g, !!state.active, frame);
    case "device-stand":
      return deviceStand(p, lit ? g : p);
    case "pet-bowl":
      p(3, 10, 10, 4, P.steelLo);
      p(4, 9, 8, 2, P.steel);
      p(5, 9, 6, 1, P.coffee);
      p(6, 8, 2, 1, P.cardboard);
      p(4, 14, 8, 1, P.metalLo);
      return;
    case "bird-cage":
      p(7, 6, 2, 8, P.darkWood);
      p(4, 13, 8, 2, P.darkWoodLo);
      p(3, -16, 10, 1, P.goldDark);
      p(5, -18, 6, 2, P.gold);
      p(7, -19, 2, 1, P.goldDark);
      for (let x = 3;x < 13; x += 3)
        p(x, -15, 1, 19, P.gold);
      p(12, -15, 1, 19, P.gold);
      p(3, 4, 10, 2, P.goldDark);
      p(5, -4, 6, 1, P.darkWood);
      return;
    case "pet-bed":
      p(1, 8, 14, 7, P.petBed);
      p(2, 7, 12, 1, P.petBedHi);
      p(0, 9, 1, 5, P.petBed);
      p(15, 9, 1, 5, P.petBed);
      p(3, 10, 10, 3, P.petBedHi);
      return;
    default:
      return;
  }
}
function deviceStand(p, screen) {
  p(1, 6, 30, 9, P.metalLo);
  p(2, 7, 28, 7, P.metal);
  p(4, 9, 10, 1, P.metalLo);
  p(18, 9, 10, 1, P.metalLo);
  p(1, 14, 30, 1, P.ink);
  p(2, -15, 2, 21, P.metalLo);
  p(28, -15, 2, 21, P.metalLo);
  p(2, -15, 28, 1, P.metalHi);
  p(2, -4, 28, 2, P.metalLo);
  const device = (x, y, w, h, ui) => {
    p(x, y, w, h, P.ink);
    screen(x + 1, y + 1, w - 2, h - 2, P.screenOn);
    ui.forEach((c, i) => screen(x + 1, y + 1 + i * 2, Math.max(1, w - 2 - i % 2), 1, c));
  };
  device(5, -13, 4, 8, [P.codeA, P.chartBar, P.chatMe]);
  device(11, -13, 4, 8, [P.neonA, P.screenLine, P.codeB]);
  device(17, -12, 9, 7, [P.chatMe, P.chatThem, P.logOk]);
  device(6, -1, 8, 7, [P.chartBar, P.codeA, P.screenLine]);
  device(18, -2, 4, 8, [P.logOk, P.codeC, P.chatMe]);
}
function paperStack(p, sheets, x, bottom) {
  for (let i = 0;i < Math.min(sheets, 12); i += 1) {
    const shift = hash2(i, 31) % 2;
    p(x + shift, bottom - i, 7, 1, i % 3 === 2 ? P.paperLine : P.paper);
  }
}
function steam(p, frame) {
  for (let k = 0;k < 3; k += 1) {
    const t = (frame + k * 3) % 8;
    if (t > 4)
      continue;
    const x = 6 + (t + k) % 3 - 1;
    p(x, -12 - t * 2, t < 4 ? 2 : 1, t < 4 ? 2 : 1, P.steam);
  }
}
function gurgle(p, frame) {
  const t = frame % 75;
  if (t >= 8)
    return;
  for (let k = 0;k < 3; k += 1) {
    const y = 0 - (t + k * 3) % 9;
    if (y > -9)
      p(6 + k * 2 - (k === 2 ? 1 : 0), y, 1 + k % 2, 1 + k % 2, P.waterHi);
  }
}
function loveseat(p, W) {
  p(0, -6, W, 9, P.leatherLo);
  p(1, -5, W - 2, 7, P.leather);
  p(1, -5, W - 2, 1, P.leatherHi);
  p(0, 2, W, 11, P.leatherLo);
  for (let x = 0;x < W; x += T2) {
    p(x + 2, 3, 12, 8, P.leather);
    p(x + 2, 3, 12, 1, P.leatherHi);
  }
  p(0, -1, 3, 14, P.leatherHi);
  p(W - 3, -1, 3, 14, P.leatherHi);
  p(W - 10, -3, 5, 4, P.cushion);
  p(1, 13, 2, 2, P.ink);
  p(W - 3, 13, 2, 2, P.ink);
}
function serverRack(p, leds, frame) {
  p(1, -19, 14, 34, P.rackLo);
  p(2, -18, 12, 31, P.rack);
  p(2, -18, 12, 1, P.rackHi);
  for (let row = 0;row < 7; row += 1) {
    const y = -16 + row * 4;
    p(3, y, 10, 3, P.rackLo);
    p(4, y + 1, 5, 1, P.rackHi);
    for (let led = 0;led < 2; led += 1) {
      const v = hash2(row, led, Math.floor(frame / (1 + (row + led) % 3))) % 5;
      const color = v === 0 ? P.rackHi : v === 4 ? P.ledAmber : row === 0 && led === 0 ? P.ledBlue : P.ledGreen;
      leds(10 + led * 2, y + 1, 1, 1, color);
    }
  }
  p(1, 13, 14, 2, P.rackLo);
}
function trophy(p) {
  p(2, 3, 12, 12, P.darkWood);
  p(2, 3, 12, 1, P.darkWoodHi);
  p(3, 14, 10, 1, P.darkWoodLo);
  p(6, 8, 4, 2, P.gold);
  p(5, 0, 6, 3, P.goldDark);
  p(7, -4, 2, 4, P.goldDark);
  p(4, -11, 8, 7, P.gold);
  p(5, -5, 6, 1, P.goldDark);
  p(2, -10, 2, 1, P.gold);
  p(2, -10, 1, 4, P.gold);
  p(12, -10, 2, 1, P.gold);
  p(13, -10, 1, 4, P.gold);
  p(5, -10, 2, 3, P.white);
}
function flowers(p) {
  p(5, 7, 6, 7, P.glass);
  p(5, 7, 6, 1, P.glassHi);
  p(6, 13, 4, 1, P.steelLo);
  p(7, -2, 1, 9, P.leafLo);
  p(9, 0, 1, 7, P.leafLo);
  p(5, 1, 1, 6, P.leafLo);
  p(3, 2, 3, 2, P.leaf);
  p(10, 3, 3, 2, P.leaf);
  p(5, -5, 4, 4, P.flowerPink);
  p(6, -4, 2, 2, P.gold);
  p(9, -3, 3, 3, P.flowerRed);
  p(3, -2, 3, 3, P.flowerPink);
  p(10, -2, 1, 1, P.gold);
}
function boxes(p) {
  p(1, 2, 14, 13, P.cardboardLo);
  p(1, 2, 14, 2, P.cardboard);
  p(2, 4, 12, 10, P.cardboard);
  p(7, 2, 2, 12, P.cardboardTape);
  p(3, -8, 11, 10, P.cardboardLo);
  p(4, -8, 9, 2, P.cardboard);
  p(4, -6, 9, 7, P.cardboard);
  p(8, -8, 2, 9, P.cardboardTape);
  p(4, 8, 3, 2, P.ink);
}
function ladder(p) {
  p(3, -18, 2, 33, P.steel);
  p(11, -18, 2, 33, P.steelLo);
  for (let y = -14;y < 14; y += 6)
    p(4, y, 8, 1, P.steelLo);
  p(3, -19, 10, 2, P.metal);
  p(9, -16, 3, 3, P.white);
}
function paint(p) {
  p(2, 6, 9, 9, P.steel);
  p(2, 6, 9, 2, P.white);
  p(3, 7, 7, 1, P.markerBlue);
  p(4, 9, 1, 3, P.markerBlue);
  p(2, 14, 9, 1, P.steelLo);
  p(11, -2, 2, 14, P.darkWood);
  p(9, -5, 6, 3, P.markerBlue);
  p(1, 13, 3, 2, P.markerBlue);
}
function aquarium(cab, p, W, frame) {
  cab(0, 5, W, 10, P.darkWood);
  cab(0, 5, W, 1, P.darkWoodHi);
  cab(2, 8, 4, 4, P.darkWoodLo);
  cab(W - 6, 8, 4, 4, P.darkWoodLo);
  cab(1, -12, W - 2, 17, P.steelLo);
  p(2, -11, W - 4, 15, P.aquaWater);
  p(2, -11, W - 4, 2, P.glassHi);
  p(2, 0, W - 4, 4, P.aquaWaterLo);
  p(2, 2, W - 4, 2, P.sand);
  p(5, -6, 1, 8, P.leaf);
  p(6, -4, 1, 6, P.leafHi);
  p(W - 8, -7, 1, 9, P.leaf);
  p(W - 7, -5, 1, 7, P.leafLo);
  const fish = (offset, y, color, span) => {
    const t = (frame + offset) % (span * 2);
    const right = t < span;
    const x = 3 + (right ? t : span * 2 - 1 - t);
    p(x, y, 3, 2, color);
    p(right ? x - 1 : x + 3, y, 1, 2, color);
    p(right ? x + 2 : x, y, 1, 1, P.ink);
  };
  fish(0, -7, P.fishOrange, W - 10);
  fish(9, -3, P.fishYellow, W - 10);
  fish(17, -9, P.fishOrange, W - 10);
  const b = frame % 6;
  p(W - 12, -2 - b * 2, 1, 1, P.glassHi);
}
function deskUp(p, W, on, variant, stack = false) {
  if (variant === "multi")
    return deskMulti(p, W, on, stack);
  p(1, 12, 2, 4, P.deskLeg);
  p(W - 3, 12, 2, 4, P.deskLeg);
  p(0, 2, W, 8, P.deskTop);
  p(0, 2, W, 1, P.deskTopHi);
  p(0, 10, W, 3, P.deskFront);
  p(0, 12, W, 1, P.deskDark);
  monitor(p, 0, -11, 11, 11, on);
  p(4, 0, 3, 4, P.metalLo);
  p(2, 3, 7, 1, P.metalLo);
  p(10, 5, 12, 3, P.keyboardLo);
  p(11, 5, 10, 2, P.keyboard);
  p(23, 6, 2, 2, P.keyboard);
  if (!stack) {
    p(24, 3, 5, 4, P.paper);
    p(25, 4, 3, 1, P.paperLine);
  }
  p(W - 4, 2, 3, 4, P.white);
  p(W - 4, 2, 3, 1, P.coffee);
}
function monitor(p, x, y, w, h, on) {
  p(x, y, w, h, P.metalLo);
  p(x + 1, y + 1, w - 2, h - 2, on ? P.screenOn : P.screenOff);
  if (on)
    for (let r = 0;r * 2 < h - 3; r += 1)
      p(x + 2, y + 2 + r * 2, 2 + r * 3 % (w - 4), 1, r % 2 ? P.screenLineDim : P.screenLine);
  else
    p(x + w - 3, y + 2, 1, 1, P.metal);
}
function deskMulti(p, W, on, stack) {
  p(1, 12, 2, 4, P.deskLeg);
  p(W - 3, 12, 2, 4, P.deskLeg);
  p(0, 2, W, 8, P.deskTop);
  p(0, 2, W, 1, P.deskTopHi);
  p(0, 10, W, 3, P.deskFront);
  p(0, 12, W, 1, P.deskDark);
  monitor(p, 0, -9, 10, 9, on);
  p(4, 0, 2, 3, P.metalLo);
  monitor(p, W - 10, -9, 10, 9, on);
  p(W - 6, 0, 2, 3, P.metalLo);
  monitor(p, 11, -20, 10, 5, on);
  p(15, -15, 2, 18, P.metalLo);
  p(13, 2, 6, 2, P.metalLo);
  p(10, 5, 12, 3, P.keyboardLo);
  p(11, 5, 10, 2, P.keyboard);
  p(23, 6, 2, 2, P.keyboard);
  if (!stack)
    p(W - 8, 3, 5, 4, P.paper);
}
function deskDown(p, W, on, variant, stack = false) {
  p(1, 12, 2, 4, P.deskLeg);
  p(W - 3, 12, 2, 4, P.deskLeg);
  p(0, 1, W, 9, variant === "tidy" ? P.white : P.deskTop);
  p(0, 1, W, 1, variant === "tidy" ? P.plastic : P.deskTopHi);
  p(0, 10, W, 3, P.deskFront);
  p(0, 12, W, 1, P.deskDark);
  const lx = Math.floor(W / 2) - 6;
  p(lx, -2, 12, 7, P.metal);
  p(lx + 1, -1, 10, 5, P.metalHi);
  p(lx + 5, 1, 2, 2, on ? P.working : P.metalLo);
  p(lx - 1, 5, 14, 2, P.metalLo);
  if (variant === "phone") {
    p(1, 3, 7, 5, P.ink);
    p(1, 2, 7, 2, P.metalLo);
    p(3, 5, 3, 2, P.metal);
    p(4, 5, 1, 1, P.ledGreen);
    p(W - 8, 3, 6, 5, P.paper);
    p(W - 7, 4, 4, 1, P.markerBlue);
    p(W - 7, 6, 3, 1, P.paperLine);
    return;
  }
  if (variant === "tidy") {
    p(1, 3, 8, 5, P.markerRed);
    p(2, 3, 3, 4, P.paper);
    p(5, 3, 3, 4, P.paper);
    p(2, 4, 2, 1, P.paperLine);
    p(6, 5, 2, 1, P.paperLine);
    p(W - 6, 2, 3, 5, P.markerBlue);
    p(W - 6, 0, 1, 2, P.gold);
    p(W - 4, 1, 1, 1, P.markerRed);
    return;
  }
  p(W - 7, 3, 3, 4, P.white);
  if (variant === "boxed") {
    p(W - 10, -4, 9, 9, P.cardboardLo);
    p(W - 9, -4, 7, 8, P.cardboard);
    p(W - 6, -4, 1, 8, P.cardboardTape);
    return;
  }
  if (!stack)
    p(3, 4, 6, 4, P.paper);
}
function drawDeskChair(p, facing, occupied) {
  chair(p, facing, occupied);
}
function chair(p, facing, occupied) {
  p(3, 14, 2, 2, P.ink);
  p(11, 14, 2, 2, P.ink);
  p(7, 11, 2, 4, P.chairLo);
  p(4, 13, 8, 1, P.chairLo);
  p(3, 6, 10, 6, P.chair);
  p(4, 6, 8, 1, P.chairHi);
  if (occupied)
    return;
  if (facing === "up") {
    p(3, 9, 10, 4, P.chairLo);
    p(4, 9, 8, 1, P.chairHi);
  } else {
    p(3, 0, 10, 7, P.chairLo);
    p(4, 1, 8, 5, P.chair);
    p(4, 1, 8, 1, P.chairHi);
  }
}
function armchair(p) {
  p(1, 1, 14, 6, P.leatherLo);
  p(2, 2, 12, 4, P.leather);
  p(1, 5, 3, 9, P.leatherHi);
  p(12, 5, 3, 9, P.leatherHi);
  p(4, 6, 8, 7, P.leather);
  p(4, 6, 8, 1, P.leatherHi);
  p(1, 13, 14, 2, P.leatherLo);
}
function ceoDesk(p) {
  p(15, -6, 18, 16, P.leatherLo);
  p(16, -5, 16, 14, P.leather);
  p(17, -4, 14, 2, P.leatherHi);
  for (let y = -1;y < 8; y += 4) {
    p(19, y, 2, 2, P.leatherLo);
    p(27, y, 2, 2, P.leatherLo);
  }
  p(13, 4, 4, 10, P.leatherHi);
  p(31, 4, 4, 10, P.leatherHi);
  p(17, 8, 14, 6, P.leather);
  p(17, 8, 14, 1, P.leatherHi);
  p(18, 13, 1, 2, P.gold);
  p(29, 13, 1, 2, P.gold);
  p(0, 15, 48, 9, P.darkWoodHi);
  p(0, 15, 48, 1, P.deskTopHi);
  p(0, 24, 48, 7, P.darkWood);
  p(0, 30, 48, 1, P.darkWoodLo);
  p(0, 24, 48, 1, P.gold);
  p(4, 26, 10, 4, P.darkWoodLo);
  p(34, 26, 10, 4, P.darkWoodLo);
  p(8, 27, 2, 1, P.gold);
  p(38, 27, 2, 1, P.gold);
  p(4, 8, 12, 9, P.metalLo);
  p(5, 9, 10, 7, P.metal);
  p(9, 16, 2, 2, P.metalLo);
  p(22, 17, 8, 5, P.paper);
  p(23, 18, 6, 1, P.paperLine);
  p(23, 20, 4, 1, P.paperLine);
  p(40, 10, 2, 8, P.goldDark);
  p(37, 8, 8, 3, P.gold);
  p(19, 25, 10, 4, P.gold);
  p(20, 26, 8, 2, P.goldDark);
  p(21, 26, 1, 2, P.ink);
  p(23, 26, 1, 2, P.ink);
  p(25, 26, 2, 2, P.ink);
}
function table(p, W, H, top, hi, front) {
  p(1, H - 3, 2, 3, P.deskLeg);
  p(W - 3, H - 3, 2, 3, P.deskLeg);
  p(0, 1, W, H - 5, top);
  p(0, 1, W, 1, hi);
  p(0, H - 4, W, 2, front);
  p(0, H - 2, W, 1, P.deskDark);
  for (let x = 4;x < W - 6; x += 16) {
    p(x, 6, 6, 4, P.white);
    p(x + 1, 7, 4, 2, P.plasticLo);
  }
}
function coffeeTable(p, W) {
  p(1, 12, 2, 3, P.darkWoodLo);
  p(W - 3, 12, 2, 3, P.darkWoodLo);
  p(0, 4, W, 7, P.darkWoodHi);
  p(0, 4, W, 1, P.deskTopHi);
  p(0, 11, W, 2, P.darkWood);
  p(4, 6, 6, 4, P.markerBlue);
  p(5, 7, 4, 1, P.paper);
  p(W - 8, 5, 3, 3, P.white);
  p(W - 8, 5, 3, 1, P.coffee);
}
function sofa(p, W) {
  p(0, -6, W, 9, P.sofaLo);
  p(1, -5, W - 2, 7, P.sofa);
  p(1, -5, W - 2, 1, P.sofaHi);
  p(0, 2, W, 11, P.sofaLo);
  for (let x = 0;x < W; x += T2) {
    p(x + 2, 3, 12, 8, P.sofa);
    p(x + 2, 3, 12, 1, P.sofaHi);
  }
  p(0, -1, 3, 14, P.sofaHi);
  p(W - 3, -1, 3, 14, P.sofaHi);
  p(4, -3, 5, 4, P.cushion);
  p(1, 13, 2, 2, P.ink);
  p(W - 3, 13, 2, 2, P.ink);
}
function counter(p, W) {
  p(0, -3, W, 6, P.plastic);
  p(0, -3, W, 1, P.white);
  p(0, 3, W, 1, P.plasticLo);
  p(0, 4, W, 11, P.deskFront);
  p(0, 15, W, 1, P.deskDark);
  for (let x = 0;x < W; x += T2) {
    p(x, 4, 1, 11, P.deskDark);
    p(x + 7, 6, 2, 1, P.steel);
  }
}
function plant(p, big, variant) {
  const top = big ? -16 : -6;
  p(4, 9, 8, 6, P.pot);
  p(4, 9, 8, 1, P.potLo);
  p(5, 14, 6, 1, P.potLo);
  if (variant === "cactus") {
    p(6, top + 4, 4, 13 - top - 4, P.leaf);
    p(7, top + 5, 1, 8, P.leafHi);
    return;
  }
  p(7, top + 4, 2, 9 - top - 4, P.leafLo);
  p(2, top + 6, 6, 5, P.leaf);
  p(8, top + 3, 6, 6, P.leaf);
  p(4, top, 6, 6, P.leaf);
  p(5, top + 1, 2, 2, P.leafHi);
  p(10, top + 4, 2, 2, P.leafHi);
  p(3, top + 7, 2, 2, P.leafHi);
  if (big) {
    p(1, top + 12, 6, 5, P.leaf);
    p(9, top + 11, 6, 5, P.leaf);
    p(2, top + 13, 2, 2, P.leafHi);
    p(11, top + 12, 2, 2, P.leafHi);
    p(5, top + 16, 6, 4, P.leafLo);
  } else {
    p(3, 6, 10, 3, P.leafLo);
  }
}
function bookshelf(p, W) {
  p(0, -18, W, 33, P.darkWood);
  p(1, -17, W - 2, 31, P.darkWoodLo);
  for (let shelf = 0;shelf < 3; shelf += 1) {
    const y = -16 + shelf * 10;
    let x = 2;
    let n = shelf * 3;
    while (x < W - 3) {
      const width = 2 + hash2(shelf, x) % 2;
      const height = 6 + hash2(x, shelf) % 3;
      p(x, y + 9 - height, width, height, P.books[n % P.books.length]);
      x += width + (hash2(n, 7) % 3 === 0 ? 1 : 0);
      n += 1;
    }
    p(1, y + 9, W - 2, 1, P.darkWoodHi);
  }
  p(0, 14, W, 1, P.darkWoodLo);
}
function rug(p, W, H, variant) {
  const [base, line] = variant === "blue" ? [P.rugBlue, P.rugCream] : variant === "cream" ? [P.rugCream, P.goldDark] : [P.rugRed, P.rugCream];
  p(1, 1, W - 2, H - 2, base);
  p(3, 3, W - 6, 1, line);
  p(3, H - 4, W - 6, 1, line);
  p(3, 3, 1, H - 6, line);
  p(W - 4, 3, 1, H - 6, line);
  for (let y = 8;y < H - 8; y += 8)
    for (let x = 8;x < W - 8; x += 8)
      p(x, y, 2, 2, line);
  for (let x = 2;x < W - 2; x += 3) {
    p(x, 0, 1, 1, line);
    p(x, H - 1, 1, 1, line);
  }
}
function lookOf(a, key, characters) {
  const [shirt, shade] = SHIRTS[a.outfit] ?? SHIRTS[0];
  const person = { shirt, shade, skin: SKINS[a.skin] ?? SKINS[0], hair: HAIRS[a.hair] ?? HAIRS[0], hairStyle: a.hairStyle, pants: pantsFor(key), accessory: a.accessory, wear: accessoryOf(a.accessory) };
  const skin = a.character ? characters?.get(a.character) : undefined;
  if (!skin)
    return person;
  const dressed = { skin, coat: coatOf(skin, a.coat) };
  const owner = { skin: person.skin, hair: person.hair, shirt: person.shirt, shade: person.shade, pants: person.pants };
  const body = (part, fallback) => {
    const value = skin.body[part];
    if (!value)
      return fallback;
    if (value.startsWith("$"))
      return dressed.coat.colors[value.slice(1)] ?? fallback;
    if (value.startsWith("%"))
      return owner[value.slice(1)] ?? fallback;
    if (value.startsWith("@"))
      return P[value.slice(1)] ?? fallback;
    return value;
  };
  return {
    ...person,
    skin: body("hands", person.skin),
    shirt: body("shirt", person.shirt),
    shade: body("shade", person.shade),
    pants: body("pants", person.pants),
    ...skin.body.shoes ? { shoe: body("shoes", P.shoe) } : {},
    dressed,
    owner
  };
}
function lookId(look) {
  const d = look.dressed ? `${look.dressed.skin.id}/${look.dressed.coat.id}/${look.owner?.skin}${look.owner?.hair}` : "";
  return `${look.skin}${look.hair}${look.hairStyle}${look.shirt}${look.shade}${look.pants}${look.wear?.id ?? ""}${look.shoe ?? ""}${d}`;
}
function shoeOf(look) {
  return look.shoe ?? P.shoe;
}
function part(p, look, which, dx = 0, dy = 0) {
  const d = look.dressed;
  if (!d || !look.owner)
    return false;
  const skin = d.skin;
  const piece = which === "chest" ? skin.chest : which === "mini" ? skin.mini : which.startsWith("tail-") ? skin.tail[which.slice(5)] : which === "sleep" ? skin.head.sleep ?? skin.head.front : skin.head[which];
  if (!piece)
    return false;
  const clipped = (x, y, w, h, c) => {
    if (x >= 0 && x < CHAR_W)
      p(x, y, w, h, c);
  };
  paintPart(clipped, piece, d, look.owner, dx, dy);
  return true;
}
function lookFor(key) {
  return lookOf(defaultAppearance(key), key);
}
function accessory(p, look, view, holds = true, body = p) {
  const wear = look.wear;
  if (!wear)
    return;
  if (wear.anchor === "hand" && (!holds || view !== "front"))
    return;
  const onBody = wear.anchor === "neck" || wear.anchor === "back" || wear.anchor === "hand";
  paintWear(onBody ? body : p, wear, view, ownerOf(look));
}
function moved(p, dx, dy) {
  return (x, y, w, h, c) => {
    const x0 = Math.max(0, x + dx);
    const x1 = Math.min(CHAR_W, x + dx + w);
    if (x1 > x0)
      p(x0, y + dy, x1 - x0, h, c);
  };
}
function ownerOf(look) {
  return look.owner ?? { skin: look.skin, hair: look.hair, shirt: look.shirt, shade: look.shade, pants: look.pants };
}
var MOVING_POSES = new Set(["phone", "rock", "feet", "water", "ball", "read"]);
var CHAIR_POSES = new Set(["phone", "rock", "feet"]);
function drawCharacter(p, look, pose, facing, frame = 0) {
  if (pose === "type")
    return facing === "down" ? sitFront(p, look, frame) : sitBack(p, look, frame);
  if (pose === "sofa")
    return sofaSit(p, look);
  if (pose === "phone")
    return chairPhone(p, look, frame);
  if (pose === "rock")
    return chairRock(p, look, frame);
  if (pose === "feet")
    return chairFeet(p, look, frame);
  if (pose === "read")
    return readLetter(p, look, frame);
  if (pose === "ball")
    return kickBall(p, look, frame);
  if (pose === "water") {
    const q = facing === "left" ? (x, y, w, h, c) => p(CHAR_W - x - w, y, w, h, c) : p;
    return waterPlant(q, look, frame);
  }
  if (pose === "window")
    return drawCharacter(p, look, "stand", "up", 0);
  if (facing === "left") {
    const mirrored = (x, y, w, h, c) => p(CHAR_W - x - w, y, w, h, c);
    return side(mirrored, look, pose === "walk" ? frame : 0);
  }
  if (facing === "right")
    return side(p, look, pose === "walk" ? frame : 0);
  const walkFrame = pose === "walk" ? frame % 4 : 0;
  const bob = walkFrame % 2 === 1 ? -1 : 0;
  const q = (x, y, w, h, c) => p(x, y + bob, w, h, c);
  if (facing === "down")
    part(q, look, "tail-front");
  legsFront(p, look, walkFrame);
  torso(q, look, facing === "down");
  head(q, look, facing === "down" ? "front" : "back");
  if (pose === "wait") {
    arm(q, look, "left", 0);
    q(12, 6, 2, 8, look.shirt);
    q(12, 4, 2, 2, look.skin);
  } else if (pose === "stand" && facing === "down") {
    arm(q, look, "left", 0);
    q(11, 13, 2, 5, look.shade);
    q(9, 14, 3, 3, P.white);
    q(9, 14, 3, 1, P.coffee);
  } else {
    const swing = walkFrame === 1 ? 1 : walkFrame === 3 ? -1 : 0;
    arm(q, look, "left", swing);
    arm(q, look, "right", -swing);
  }
  if (facing === "up")
    part(q, look, "tail-back");
  accessory(q, look, facing === "down" ? "front" : "back", !(pose === "stand" && facing === "down"));
}
function head(p, look, view) {
  if (part(p, look, view))
    return;
  if (view === "sleep") {
    head(p, look, "front");
    p(5, 8, 2, 1, P.eye);
    p(9, 8, 2, 1, P.eye);
    p(6, 7, 1, 1, look.skin);
    p(9, 7, 1, 1, look.skin);
    return;
  }
  p(4, 4, 8, 8, look.skin);
  p(4, 11, 8, 1, look.skin);
  if (look.hairStyle === 4) {
    if (view === "front") {
      p(4, 3, 8, 1, look.hair);
      p(6, 7, 1, 2, P.eye);
      p(9, 7, 1, 2, P.eye);
      p(7, 10, 2, 1, P.mouth);
    } else {
      p(4, 3, 8, 5, look.hair);
    }
    return;
  }
  if (look.hairStyle === 3)
    p(6, 0, 4, 2, look.hair);
  if (view === "front") {
    p(4, 2, 8, 3, look.hair);
    p(3, 3, 1, 4, look.hair);
    p(12, 3, 1, 4, look.hair);
    if (look.hairStyle === 1) {
      p(3, 5, 2, 7, look.hair);
      p(11, 5, 2, 7, look.hair);
    } else if (look.hairStyle === 2) {
      p(5, 1, 2, 1, look.hair);
      p(9, 1, 2, 1, look.hair);
      p(4, 5, 1, 1, look.hair);
    } else {
      p(4, 5, 2, 1, look.hair);
    }
    p(6, 7, 1, 2, P.eye);
    p(9, 7, 1, 2, P.eye);
    p(7, 10, 2, 1, P.mouth);
  } else {
    p(4, 2, 8, 9, look.hair);
    p(3, 3, 1, 6, look.hair);
    p(12, 3, 1, 6, look.hair);
    if (look.hairStyle === 1)
      p(4, 11, 8, 2, look.hair);
    if (look.hairStyle === 2) {
      p(5, 1, 2, 1, look.hair);
      p(9, 1, 2, 1, look.hair);
    }
  }
}
function torso(p, look, front) {
  p(4, 12, 8, 7, look.shirt);
  p(4, 12, 1, 7, look.shade);
  p(4, 18, 8, 1, look.shade);
  if (front)
    p(7, 12, 2, 2, look.shade);
  if (front)
    part(p, look, "chest");
}
function arm(p, look, which, swing) {
  const x = which === "left" ? 2 : 12;
  p(x, 12 + Math.max(0, swing), 2, 6, which === "left" ? look.shade : look.shirt);
  p(x, 18 + swing, 2, 1, look.skin);
}
function legsFront(p, look, frame) {
  const leftUp = frame === 1 ? 1 : 0;
  const rightUp = frame === 3 ? 1 : 0;
  p(5, 19, 6, 2, look.pants);
  p(5, 21, 3, 3 - leftUp, look.pants);
  p(8, 21, 3, 3 - rightUp, look.pants);
  p(4, 24 - leftUp, 4, 2, shoeOf(look));
  p(8, 24 - rightUp, 4, 2, shoeOf(look));
}
function side(p, look, frame) {
  const step = frame % 4;
  const bob = step % 2 === 1 ? -1 : 0;
  const q = (x, y, w, h, c) => p(x, y + bob, w, h, c);
  part(q, look, "tail-side");
  if (step % 2 === 1) {
    p(5, 19, 6, 2, look.pants);
    p(4, 21, 3, 3, look.pants);
    p(9, 21, 3, 3, look.pants);
    p(3, 24, 4, 2, shoeOf(look));
    p(9, 24, 5, 2, shoeOf(look));
  } else {
    p(6, 19, 5, 5, look.pants);
    p(6, 24, 6, 2, shoeOf(look));
  }
  q(5, 12, 6, 7, look.shirt);
  q(5, 18, 6, 1, look.shade);
  const swing = step === 1 ? 2 : step === 3 ? -2 : 0;
  q(7 + swing, 13, 2, 5, look.shade);
  q(7 + swing, 18, 2, 1, look.skin);
  sideHead(q, look);
  accessory(q, look, "side");
}
function sideHead(p, look, dx = 0) {
  if (part(p, look, "side", dx))
    return;
  p(5 + dx, 4, 7, 8, look.skin);
  p(12 + dx, 7, 1, 2, look.skin);
  p(5 + dx, 2, 7, 3, look.hair);
  p(4 + dx, 3, 3, 6, look.hair);
  if (look.hairStyle === 1)
    p(4 + dx, 5, 3, 7, look.hair);
  if (look.hairStyle === 2)
    p(6 + dx, 1, 2, 1, look.hair);
  p(10 + dx, 7, 1, 2, P.eye);
}
function seated(p, look, dx = 0, hands = true) {
  part(p, look, "tail-front", dx);
  p(5, 19, 6, 2, look.pants);
  p(5, 21, 2, 3, look.pants);
  p(9, 21, 2, 3, look.pants);
  p(4, 24, 3, 2, shoeOf(look));
  p(9, 24, 3, 2, shoeOf(look));
  const q = (x, y, w, h, c) => p(x + dx, y + 1, w, h, c);
  torso(q, look, true);
  if (hands) {
    q(2, 12, 2, 6, look.shade);
    q(12, 12, 2, 6, look.shirt);
  }
  head(q, look, "front");
  accessory(q, look, "front", false);
}
function chairPhone(p, look, frame) {
  seated(p, look, 0, false);
  p(3, 14, 2, 5, look.shade);
  p(11, 14, 2, 5, look.shirt);
  p(5, 17, 6, 4, P.ink);
  p(6, 18, 4, 2, P.screenLine);
  p(5 + frame % 2 * 4, 18, 2, 1, look.skin);
  p(5, 20, 1, 1, look.skin);
  p(10, 20, 1, 1, look.skin);
}
function chairRock(p, look, frame) {
  const sway = [0, 1, 0, -1][frame % 4];
  seated(p, look, sway, true);
  p(4 + sway, 19, 2, 1, look.skin);
  p(10 + sway, 19, 2, 1, look.skin);
}
function chairFeet(p, look, frame) {
  p(2, 13, 6, 7, look.shirt);
  p(2, 19, 6, 1, look.shade);
  if (look.dressed)
    sideHead(p, look, -3);
  else {
    p(2, 4, 7, 8, look.skin);
    p(2, 2, 7, 3, look.hair);
    p(1, 3, 2, 6, look.hair);
    if (look.hairStyle === 1)
      p(1, 5, 2, 7, look.hair);
    p(7, 7, 1, 2, P.eye);
  }
  p(0, 6, 2, 4, look.shade);
  p(8, 11, 2, 2, look.shade);
  p(7, 18, 7, 2, look.pants);
  p(12, 16, 2, 3, look.pants);
  p(13, 14 - frame % 2, 3, 3, shoeOf(look));
  p(3, 20, 4, 3, look.pants);
  accessory(moved(p, -3, 0), look, "side", false, moved(p, -3, 1));
}
function readLetter(p, look, frame) {
  part(p, look, "tail-front");
  legsFront(p, look, 0);
  torso(p, look, true);
  head(p, look, "front");
  accessory(p, look, "front", false);
  const lift = frame % 2;
  p(3, 14 - lift, 10, 7, P.envelope);
  p(3, 14 - lift, 10, 1, P.mailHandoff);
  p(5, 16 - lift, 6, 1, P.paperLine);
  p(5, 18 - lift, 4, 1, P.paperLine);
  p(2, 16 - lift, 1, 2, look.skin);
  p(13, 16 - lift, 1, 2, look.skin);
}
function kickBall(p, look, frame) {
  const f = frame % 4;
  part(p, look, "tail-front");
  legsFront(p, look, f === 1 ? 1 : f === 3 ? 3 : 0);
  torso(p, look, true);
  head(p, look, "front");
  arm(p, look, "left", f === 1 ? 1 : 0);
  arm(p, look, "right", f === 3 ? 1 : 0);
  accessory(p, look, "front", true);
  const y = [21, 15, 21, 15][f];
  const x = f < 2 ? 3 : 10;
  p(x, y, 4, 4, P.white);
  p(x + 1, y + 1, 2, 2, P.ink);
}
function waterPlant(p, look, frame) {
  side(p, look, 0);
  p(11, 13, 4, 4, P.steel);
  p(11, 13, 4, 1, P.steelLo);
  p(15, 12, 1, 2, P.steelLo);
  p(9, 14, 2, 1, look.skin);
  const d = frame % 4;
  p(15, 15 + d * 2, 1, 1, P.water);
  if (d < 2)
    p(14, 19 + d * 2, 1, 1, P.waterHi);
}
function sitBack(p, look, frame) {
  p(5, 19, 6, 3, look.pants);
  p(4, 12, 8, 8, look.shirt);
  p(4, 12, 1, 8, look.shade);
  const lift = frame % 2;
  p(2, 13 - lift, 2, 5, look.shade);
  p(12, 12 + lift, 2, 5, look.shirt);
  head(p, look, "back");
  part(p, look, "tail-back");
  accessory(p, look, "back");
}
function sitFront(p, look, frame) {
  torso(p, look, true);
  const lift = frame % 2;
  p(2, 13, 2, 5, look.shade);
  p(12, 13, 2, 5, look.shirt);
  p(4, 18 - lift, 2, 1, look.skin);
  p(10, 17 + lift, 2, 1, look.skin);
  head(p, look, "front");
  accessory(p, look, "front", false);
}
function sofaSit(p, look) {
  p(4, 19, 8, 2, look.pants);
  p(5, 21, 2, 3, look.pants);
  p(9, 21, 2, 3, look.pants);
  p(4, 24, 3, 2, shoeOf(look));
  p(9, 24, 3, 2, shoeOf(look));
  p(4, 13, 8, 6, look.shirt);
  p(4, 13, 1, 6, look.shade);
  p(1, 6, 3, 2, look.shade);
  p(2, 8, 2, 5, look.shade);
  p(12, 6, 3, 2, look.shirt);
  p(12, 8, 2, 5, look.shirt);
  const q = (x, y, w, h, c) => p(x, y + 1, w, h, c);
  head(q, look, "sleep");
  accessory(q, look, "front", false);
}
var GLYPHS = {
  "!": [".##.", ".##.", ".##.", ".##.", "....", ".##.", ".##."],
  "?": [".###.", "#...#", "....#", "..##.", "..#..", ".....", "..#.."]
};
var BUBBLE_W = 13;
var BUBBLE_H = 13;
function drawBubble(p, glyph, color) {
  p(0, 0, 13, 11, color);
  p(1, 1, 11, 9, P.bubble);
  p(5, 11, 3, 1, color);
  p(6, 12, 1, 1, color);
  const rows = GLYPHS[glyph];
  const ox = 4;
  rows.forEach((row, dy) => {
    for (let dx = 0;dx < row.length; dx += 1)
      if (row[dx] === "#")
        p(ox + dx, 2 + dy, 1, 1, color);
  });
}
var INTERN_W = 10;
var INTERN_H = 16;
function internLook(own, parent, shirt) {
  const base = parent?.dressed ? { ...parent, hairStyle: own.hairStyle } : shirt ? { ...own, shirt } : own;
  return parent ? { ...base, accessory: parent.accessory, wear: parent.wear } : base;
}
function drawIntern(p, look, stateColor) {
  p(3, 12, 4, 2, look.pants);
  p(3, 14, 2, 2, shoeOf(look));
  p(5, 14, 2, 2, shoeOf(look));
  p(2, 7, 6, 5, look.shirt);
  p(2, 7, 1, 5, look.shade);
  p(7, 9, 2, 1, look.skin);
  if (!part(p, look, "mini")) {
    p(2, 1, 6, 6, look.skin);
    p(2, 0, 6, 2, look.hair);
    p(1, 1, 1, 3, look.hair);
    p(4, 3, 1, 1, P.eye);
    p(6, 3, 1, 1, P.eye);
  }
  if (look.wear)
    paintWear(p, look.wear, "mini", ownerOf(look));
  p(6, 9, 4, 3, P.metal);
  p(6, 9, 4, 1, P.metalHi);
  p(8, 10, 1, 1, stateColor);
}
var FLAG_W = 7;
var FLAG_H = 10;
function drawFlag(p) {
  p(0, 0, 1, 10, P.ink);
  p(1, 0, 6, 5, P.needsYouLo);
  p(1, 0, 5, 4, P.needsYou);
  p(3, 1, 1, 2, P.white);
}
var ENVELOPE_W = 11;
var ENVELOPE_H = 8;
function drawEnvelope(p, color) {
  p(0, 0, 11, 8, P.ink);
  p(1, 1, 9, 6, P.envelope);
  p(1, 1, 1, 1, color);
  p(2, 2, 1, 1, color);
  p(3, 3, 1, 1, color);
  p(4, 4, 3, 1, color);
  p(7, 3, 1, 1, color);
  p(8, 2, 1, 1, color);
  p(9, 1, 1, 1, color);
  p(1, 6, 9, 1, color);
}
function drawEnvelopeCount(p, text) {
  p(0, 0, textWidth(text) + 2, 7, P.ink);
  drawText(p, text, 1, 1, P.envelope);
}
var envelopeCountSize = (text) => ({ w: textWidth(text) + 2, h: 7 });
function drawClockHands(p, hours, minutes) {
  const hand = (turns, length, color) => {
    const a = turns * Math.PI * 2;
    for (let i = 1;i <= length; i += 1)
      p(7 + Math.round(Math.sin(a) * i), 8 - Math.round(Math.cos(a) * i), 1, 1, color);
  };
  hand(minutes / 60, 3, P.ink);
  hand((hours % 12 + minutes / 60) / 12, 2, P.markerRed);
  p(7, 8, 1, 1, P.ink);
}
function drawNoticeNumbers(p, waiting, working) {
  const num = (n) => n > 99 ? "99" : String(Math.max(0, Math.floor(n)));
  p(4, 7, 1, 3, P.ink);
  p(4, 11, 1, 1, P.ink);
  p(18, 7, 1, 5, P.ink);
  p(19, 8, 1, 3, P.ink);
  p(20, 9, 1, 1, P.ink);
  const a = num(waiting);
  const b = num(working);
  drawText(p, a, 14 - textWidth(a), 7, waiting > 0 ? P.markerRed : P.ink);
  drawText(p, b, 28 - textWidth(b), 7, P.ink);
}
var FONT = {
  "0": ["111", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "111"],
  "2": ["111", "001", "111", "100", "111"],
  "3": ["111", "001", "111", "001", "111"],
  "4": ["101", "101", "111", "001", "001"],
  "5": ["111", "100", "111", "001", "111"],
  "6": ["111", "100", "111", "101", "111"],
  "7": ["111", "001", "010", "010", "010"],
  "8": ["111", "101", "111", "101", "111"],
  "9": ["111", "101", "111", "001", "111"],
  "+": ["000", "010", "111", "010", "000"],
  С: ["111", "100", "100", "100", "111"],
  Д: [".###", ".#.#", ".#.#", "####", "#..#"],
  А: ["010", "101", "111", "101", "101"],
  Ё: ["111", "100", "110", "100", "111"],
  Т: ["111", "010", "010", "010", "010"],
  Я: ["111", "101", "111", "011", "101"]
};
function textWidth(text) {
  return Math.max(0, [...text].reduce((sum, ch) => sum + glyphWidth(ch) + 1, 0) - 1);
}
var glyphWidth = (ch) => FONT[ch]?.[0].length ?? 3;
function drawText(p, text, x, y, color) {
  let ox = x;
  for (const ch of text) {
    const rows = FONT[ch];
    const w = glyphWidth(ch);
    if (!rows) {
      ox += w + 1;
      continue;
    }
    rows.forEach((row, dy) => {
      for (let dx = 0;dx < row.length; dx += 1)
        if (row[dx] === "1" || row[dx] === "#")
          p(ox + dx, y + dy, 1, 1, color);
    });
    if (ch === "Ё") {
      p(ox, y - 1, 1, 1, color);
      p(ox + 2, y - 1, 1, 1, color);
    }
    ox += w + 1;
  }
}
var PLACARD_W = 13;
var PLACARD_H = 17;
function drawPlacard(p, glyph, color) {
  p(0, 0, 13, 10, color);
  p(1, 1, 11, 8, P.paper);
  p(6, 10, 1, 7, P.darkWood);
  const rows = glyph === "!" ? [".#.", ".#.", ".#.", "...", ".#."] : ["###", "..#", ".##", "...", ".#."];
  rows.forEach((row, dy) => {
    for (let dx = 0;dx < 3; dx += 1)
      if (row[dx] === "#")
        p(5 + dx, 2 + dy, 1, 1, color);
  });
}
var CLOUD_W = 15;
var CLOUD_H = 13;
function drawCloud(p, icon) {
  p(2, 0, 11, 10, P.bubble);
  p(0, 2, 15, 6, P.bubble);
  p(1, 1, 13, 8, P.bubble);
  p(2, 0, 11, 1, P.paperLine);
  p(0, 2, 1, 6, P.paperLine);
  p(14, 2, 1, 6, P.paperLine);
  p(2, 9, 11, 1, P.paperLine);
  p(4, 10, 2, 2, P.bubble);
  p(3, 12, 1, 1, P.bubble);
  const q = (x, y, w, h, c) => p(4 + x, 2 + y, w, h, c);
  switch (icon) {
    case "coffee":
      q(0, 2, 5, 4, P.white);
      q(1, 3, 3, 1, P.coffee);
      q(5, 3, 1, 2, P.white);
      q(1, 0, 1, 1, P.steelLo);
      q(3, 0, 1, 1, P.steelLo);
      return;
    case "talk":
      q(0, 0, 7, 5, P.mailHandoff);
      q(1, 5, 2, 1, P.mailHandoff);
      q(1, 2, 1, 1, P.white);
      q(3, 2, 1, 1, P.white);
      q(5, 2, 1, 1, P.white);
      return;
    case "dots":
      q(0, 3, 1, 1, P.ink);
      q(3, 3, 1, 1, P.ink);
      q(6, 3, 1, 1, P.ink);
      return;
    case "laugh":
      q(1, 0, 5, 6, P.gold);
      q(0, 1, 7, 4, P.gold);
      q(1, 2, 2, 1, P.ink);
      q(4, 2, 2, 1, P.ink);
      q(2, 4, 3, 1, P.blocked);
      return;
    case "chart":
      q(0, 4, 1, 2, P.markerBlue);
      q(2, 3, 1, 3, P.markerBlue);
      q(4, 1, 1, 5, P.markerGreen);
      q(1, 1, 1, 1, P.markerRed);
      q(2, 0, 4, 1, P.markerRed);
      q(6, 0, 1, 2, P.markerRed);
      return;
    case "fish":
      q(1, 2, 4, 3, P.fishOrange);
      q(0, 3, 1, 1, P.fishOrange);
      q(5, 1, 2, 5, P.fishOrange);
      q(2, 3, 1, 1, P.ink);
      return;
    default:
      return;
  }
}

// @plugin/editor/theme.ts
var RUG_VARIANTS = ["red", "blue", "cream"];
var PLANT_VARIANTS = ["leafy", "cactus"];
var DEFAULT_THEME = { id: "day", name: "Дневной офис", palette: {}, floors: {}, furniture: {} };
var THEME_STORAGE_KEY = "theme";
var COLOR5 = /^#[0-9a-f]{6}$/i;
var isObj6 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function parseTheme(raw, file) {
  const errors = [];
  const at = (field, message) => errors.push(`${file}: ${field}: ${message}`);
  if (!isObj6(raw))
    return { theme: null, errors: [`${file}: ожидается JSON-объект`] };
  if (raw.version !== 1)
    at("version", "должно быть 1");
  const id = typeof raw.id === "string" && /^[a-z0-9-]+$/.test(raw.id) ? raw.id : (at("id", "латиница в нижнем регистре, цифры и «-»"), "");
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : (at("name", "нужно название"), "");
  const palette = {};
  if (raw.palette !== undefined && !isObj6(raw.palette))
    at("palette", 'ожидается объект { "<цвет>": "#rrggbb" }');
  for (const [key, value] of Object.entries(isObj6(raw.palette) ? raw.palette : {})) {
    if (!(key in BASE_PALETTE)) {
      at(`palette.${key}`, "нет такого цвета в палитре");
      continue;
    }
    if (key === "books") {
      if (Array.isArray(value) && value.length > 0 && value.every((c) => typeof c === "string" && COLOR5.test(c)))
        palette.books = value;
      else
        at("palette.books", 'ожидается непустой массив "#rrggbb"');
      continue;
    }
    if (typeof value === "string" && COLOR5.test(value))
      palette[key] = value;
    else
      at(`palette.${key}`, `${JSON.stringify(value)} — ожидается "#rrggbb"`);
  }
  const floors = {};
  for (const [from, to] of Object.entries(isObj6(raw.floors) ? raw.floors : {})) {
    if (!FLOORS.includes(from) || !FLOORS.includes(String(to))) {
      at(`floors.${from}`, `пол «${String(to)}»: есть только ${FLOORS.join(", ")}`);
      continue;
    }
    floors[from] = to;
  }
  const furniture = {};
  const f = isObj6(raw.furniture) ? raw.furniture : {};
  if (f.rug !== undefined) {
    if (RUG_VARIANTS.includes(f.rug))
      furniture.rug = f.rug;
    else
      at("furniture.rug", `ожидается одно из: ${RUG_VARIANTS.join(", ")}`);
  }
  if (f.plant !== undefined) {
    if (PLANT_VARIANTS.includes(f.plant))
      furniture.plant = f.plant;
    else
      at("furniture.plant", `ожидается одно из: ${PLANT_VARIANTS.join(", ")}`);
  }
  return errors.length ? { theme: null, errors } : { theme: { id, name, palette, floors, furniture }, errors: [] };
}
function pickTheme(themes, stored) {
  return themes.find((t) => t.id === stored) ?? themes[0] ?? DEFAULT_THEME;
}
function applyPalette(theme, sky) {
  setPalette(theme.palette, sky);
}

// @plugin/editor/skins.ts
var SKIN_FORMAT = 1;
var DECOR_STORAGE_KEY = "decor";
var COLOR6 = /^#[0-9a-f]{6}$/i;
var ID5 = /^[a-z0-9][a-z0-9-]*$/;
var isObj7 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var FLOOR_NAMES = {
  wood: "Дерево",
  parquet: "Паркет",
  "carpet-red": "Красный ковролин",
  "carpet-blue": "Синий ковролин",
  "carpet-green": "Зелёный ковролин",
  tile: "Плитка",
  concrete: "Бетон",
  marble: "Мрамор",
  raised: "Фальшпол"
};
var WALL_NAMES = { plain: "Светлая штукатурка", navy: "Тёмно-синие", stripes: "Обои в полоску", rose: "Розовые", sage: "Шалфей", bare: "Голая штукатурка" };
var BUILTIN_ITEMS = {
  rug: [
    ["red", "Красный"],
    ["blue", "Синий"],
    ["cream", "Кремовый"]
  ],
  plant: [
    ["", "Куст"],
    ["cactus", "Кактус"]
  ],
  "big-plant": [
    ["", "Куст"],
    ["cactus", "Кактус"]
  ],
  desk: [
    ["", "Обычный"],
    ["multi", "Три монитора"],
    ["phone", "С телефоном"],
    ["tidy", "Аккуратный, с ежедневником"],
    ["boxed", "С коробкой"]
  ],
  whiteboard: [
    ["", "Заметки"],
    ["arch", "Схема архитектуры"]
  ],
  "floor-lamp": [
    ["", "Торшер с абажуром"],
    ["arc", "Дуговой торшер"],
    ["paper", "Бумажный фонарь"]
  ],
  "wall-lamp": [
    ["", "Бра с абажуром"],
    ["globe", "Бра-шар"],
    ["bulb", "Лампочка на проводе"]
  ],
  "desk-lamp": [
    ["", "Банкирская лампа"],
    ["arm", "Лампа на ножке"]
  ],
  candles: [
    ["", "Три свечи"],
    ["jar", "Свеча в банке"]
  ],
  garland: [
    ["", "Тёплая гирлянда"],
    ["rainbow", "Разноцветная гирлянда"]
  ],
  "neon-sign": [
    ["", "Неон: чашка кофе"],
    ["heart", "Неон: сердце"],
    ["247", "Неон: 24/7"]
  ],
  "night-light": [
    ["", "Ночник-луна"],
    ["star", "Ночник-звезда"]
  ]
};
var LIGHT_TARGETS = new Set(["floor-lamp", "wall-lamp", "desk-lamp", "candles", "garland", "neon-sign", "night-light"]);
function builtinVariants() {
  const out = [];
  for (const f of FLOORS)
    out.push({ id: `builtin:floor:${f}`, name: FLOOR_NAMES[f], target: "floor", pack: "builtin", base: f });
  for (const w of WALLS)
    out.push({ id: `builtin:wall:${w}`, name: WALL_NAMES[w], target: "wall", pack: "builtin", base: w });
  for (const [type, list] of Object.entries(BUILTIN_ITEMS)) {
    for (const [base, name] of list)
      out.push({ id: `builtin:${type}:${base || "plain"}`, name, target: type, pack: "builtin", base });
  }
  return out;
}
function spriteLimits(target) {
  if (target === "floor")
    return { w: 16, h: 16 };
  if (target === "wall")
    return null;
  if (target === "chair")
    return { w: 16, h: 16 };
  const spec = FURNITURE[target];
  if (spec.mount === "wall")
    return null;
  return { w: spec.w * 16, h: spec.h * 16 + 20 };
}
function parsePalette(raw, at, field) {
  if (raw === undefined)
    return;
  if (!isObj7(raw)) {
    at(field, 'ожидается объект { "<цвет палитры>": "#rrggbb" }');
    return;
  }
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in BASE_PALETTE) || key === "books")
      at(`${field}.${key}`, "нет такого цвета в палитре (см. docs/skin-packs.md)");
    else if (typeof value !== "string" || !COLOR6.test(value))
      at(`${field}.${key}`, `${JSON.stringify(value)} — ожидается "#rrggbb"`);
    else
      out[key] = value;
  }
  return out;
}
function parseSprite(raw, target, at, field) {
  const limits = spriteLimits(target);
  if (!limits) {
    at(field, `спрайт для «${target}» не поддерживается: только палитра`);
    return;
  }
  if (!isObj7(raw)) {
    at(field, 'ожидается объект { "w", "h", "legend", "rows" }');
    return;
  }
  const w = raw.w;
  const h = raw.h;
  if (typeof w !== "number" || typeof h !== "number" || !Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > limits.w || h > limits.h) {
    at(field, `размер ${JSON.stringify(w)}×${JSON.stringify(h)}: целые, не больше ${limits.w}×${limits.h}`);
    return;
  }
  if (!isObj7(raw.legend)) {
    at(`${field}.legend`, 'ожидается объект { "a": "#rrggbb" | "@цветПалитры" }');
    return;
  }
  const legend = {};
  for (const [ch, color] of Object.entries(raw.legend)) {
    if ([...ch].length !== 1 || ch === "." || ch === " ")
      at(`${field}.legend.${ch}`, "ключ — один символ, кроме «.» и пробела (они прозрачные)");
    else if (typeof color === "string" && (COLOR6.test(color) || color.startsWith("@") && (color.slice(1) in BASE_PALETTE) && color !== "@books"))
      legend[ch] = color;
    else
      at(`${field}.legend.${ch}`, `${JSON.stringify(color)} — ожидается "#rrggbb" или "@цветПалитры"`);
  }
  const rows = raw.rows;
  if (!Array.isArray(rows) || rows.length !== h) {
    at(`${field}.rows`, `ожидается ${h} строк`);
    return;
  }
  let ok = true;
  rows.forEach((row, i) => {
    if (typeof row !== "string" || [...row].length !== w) {
      at(`${field}.rows[${i}]`, `ожидается строка из ${w} символов`);
      ok = false;
      return;
    }
    for (const ch of row) {
      if (ch !== "." && ch !== " " && !(ch in legend)) {
        at(`${field}.rows[${i}]`, `символ «${ch}» не описан в legend`);
        ok = false;
        return;
      }
    }
  });
  return ok ? { w, h, legend, rows } : undefined;
}
function parsePack(raw, file) {
  const errors = [];
  const at = (field, message) => errors.push(`${file}: ${field}: ${message}`);
  if (!isObj7(raw))
    return { pack: null, errors: [`${file}: ожидается JSON-объект`] };
  if (raw.format !== SKIN_FORMAT)
    at("format", `должно быть ${SKIN_FORMAT}`);
  const id = typeof raw.id === "string" && ID5.test(raw.id) && raw.id !== "builtin" ? raw.id : (at("id", "латиница в нижнем регистре, цифры и «-» (не «builtin»)"), "");
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : (at("name", "нужно название"), "");
  const author = typeof raw.author === "string" ? raw.author : "";
  const license = typeof raw.license === "string" ? raw.license : "";
  if (errors.length)
    return { pack: null, errors };
  let theme = null;
  if (raw.theme !== undefined) {
    if (!isObj7(raw.theme))
      at("theme", "ожидается объект { palette, floors, furniture }");
    else {
      const parsed = parseTheme({ version: 1, id, name, ...raw.theme }, file);
      errors.push(...parsed.errors.map((e) => e.replace(`${file}: `, `${file}: theme.`)));
      theme = parsed.theme;
    }
  }
  const variants = [];
  const list = raw.variants === undefined ? [] : Array.isArray(raw.variants) ? raw.variants : (at("variants", "ожидается массив"), []);
  const seen = new Set;
  list.forEach((entry, i) => {
    const field = `variants[${i}]`;
    const before = errors.length;
    if (!isObj7(entry))
      return at(field, "ожидается объект");
    const vid = typeof entry.id === "string" && ID5.test(entry.id) ? entry.id : (at(`${field}.id`, "латиница в нижнем регистре, цифры и «-»"), "");
    if (vid && seen.has(vid))
      at(`${field}.id`, `«${vid}» уже есть в этом пакете`);
    const vname = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : (at(`${field}.name`, "нужно название"), "");
    const target = entry.target;
    if (target !== "floor" && target !== "wall" && !isFurnitureType(target)) {
      at(`${field}.target`, `${JSON.stringify(target)} — ожидается "floor", "wall" или тип мебели (desk, sofa, server-rack…)`);
      return;
    }
    let base;
    if (entry.base !== undefined) {
      const known = target === "floor" ? FLOORS : target === "wall" ? WALLS : (BUILTIN_ITEMS[target] ?? [["", ""]]).map(([b]) => b);
      if (typeof entry.base !== "string" || !known.includes(entry.base))
        at(`${field}.base`, `${JSON.stringify(entry.base)} — есть: ${known.map((k) => k || '""').join(", ")}`);
      else
        base = entry.base;
    } else if (target === "floor" || target === "wall") {
      if (entry.sprite === undefined)
        at(`${field}.base`, `для «${target}» нужен base (${target === "floor" ? "вид пола" : "стиль стены"}) или sprite`);
    }
    const palette = parsePalette(entry.palette, at, `${field}.palette`);
    const sprite = entry.sprite === undefined ? undefined : parseSprite(entry.sprite, target, at, `${field}.sprite`);
    let light;
    if (entry.light !== undefined) {
      if (!LIGHT_TARGETS.has(target))
        at(`${field}.light`, `свет бывает только у светильников: ${[...LIGHT_TARGETS].join(", ")}`);
      else if (!isObj7(entry.light))
        at(`${field}.light`, 'ожидается объект { "color": "#rrggbb", "radius": 8–96 }');
      else {
        light = {};
        const { color, radius } = entry.light;
        if (color !== undefined) {
          if (typeof color === "string" && COLOR6.test(color))
            light.color = color;
          else
            at(`${field}.light.color`, `${JSON.stringify(color)} — ожидается "#rrggbb"`);
        }
        if (radius !== undefined) {
          if (typeof radius === "number" && Number.isInteger(radius) && radius >= 8 && radius <= 96)
            light.radius = radius;
          else
            at(`${field}.light.radius`, `${JSON.stringify(radius)} — целое от 8 до 96 (пиксели)`);
        }
      }
    }
    if (!palette && !sprite && base === undefined && !light)
      at(field, "нужно хотя бы одно: base, palette, sprite или light");
    if (errors.length > before)
      return;
    seen.add(vid);
    variants.push({ id: `${id}:${vid}`, name: vname, target, pack: id, ...base !== undefined ? { base } : {}, ...palette ? { palette } : {}, ...sprite ? { sprite } : {}, ...light ? { light } : {} });
  });
  const parsed = parseCharacters(raw.characters, id, file);
  errors.push(...parsed.errors);
  const worn = parseAccessories(raw.accessories, id, file);
  errors.push(...worn.errors);
  return { pack: { id, name, author, license, theme, variants, characters: parsed.characters, accessories: worn.accessories }, errors };
}
async function loadPacks(read) {
  let files;
  try {
    files = await read("index.json");
  } catch (error) {
    return { packs: [], errors: [`skins/index.json: ${error.message}`] };
  }
  if (!Array.isArray(files))
    return { packs: [], errors: ["skins/index.json: ожидается массив имён файлов"] };
  const packs = [];
  const errors = [];
  for (const file of files) {
    if (typeof file !== "string" || !/^[a-z0-9-]+\.json$/.test(file)) {
      errors.push(`skins/index.json: ${JSON.stringify(file)} — ожидается имя файла вида "loft.json"`);
      continue;
    }
    try {
      const { pack, errors: e } = parsePack(await read(file), `skins/${file}`);
      errors.push(...e);
      if (pack && packs.some((p) => p.id === pack.id))
        errors.push(`skins/${file}: id «${pack.id}» уже есть`);
      else if (pack)
        packs.push(pack);
    } catch (error) {
      errors.push(`skins/${file}: ${error.message}`);
    }
  }
  return { packs, errors };
}
var emptyDecor = () => ({ rooms: {}, items: {}, off: [] });
function itemKey(item) {
  return `${item.room}:${item.type}:${item.x},${item.y}`;
}
function parseDecor(raw, known) {
  const out = emptyDecor();
  if (!isObj7(raw))
    return out;
  if (isObj7(raw.rooms)) {
    for (const [room, v] of Object.entries(raw.rooms)) {
      if (!isObj7(v))
        continue;
      const r = {};
      if (typeof v.floor === "string" && known.has(v.floor))
        r.floor = v.floor;
      if (typeof v.wall === "string" && known.has(v.wall))
        r.wall = v.wall;
      if (r.floor || r.wall)
        out.rooms[room] = r;
    }
  }
  if (isObj7(raw.items)) {
    for (const [k, v] of Object.entries(raw.items))
      if (typeof v === "string" && known.has(v))
        out.items[k] = v;
  }
  if (Array.isArray(raw.off))
    out.off = [...new Set(raw.off.filter((k) => typeof k === "string" && k.length > 0 && k.length < 200))].sort();
  return out;
}
function serializeDecor(d) {
  return { v: 1, rooms: JSON.parse(JSON.stringify(d.rooms)), items: { ...d.items }, off: [...d.off] };
}
function switchLight(d, key, on) {
  const off = new Set(d.off);
  if (on)
    off.delete(key);
  else
    off.add(key);
  return { rooms: JSON.parse(JSON.stringify(d.rooms)), items: { ...d.items }, off: [...off].sort() };
}
function chooseRoom(d, room, part, variant) {
  const next = { rooms: JSON.parse(JSON.stringify(d.rooms)), items: { ...d.items }, off: [...d.off] };
  const r = { ...next.rooms[room] ?? {} };
  if (variant)
    r[part] = variant;
  else
    delete r[part];
  if (r.floor || r.wall)
    next.rooms[room] = r;
  else
    delete next.rooms[room];
  return next;
}
function chooseItems(d, keys, variant) {
  const next = { rooms: JSON.parse(JSON.stringify(d.rooms)), items: { ...d.items }, off: [...d.off] };
  for (const k of keys) {
    if (variant)
      next.items[k] = variant;
    else
      delete next.items[k];
  }
  return next;
}
function withPalette(overrides, draw) {
  if (!overrides)
    return draw();
  const saved = {};
  for (const k of Object.keys(overrides))
    saved[k] = P[k];
  Object.assign(P, overrides);
  try {
    return draw();
  } finally {
    Object.assign(P, saved);
  }
}
var GLOW_COLORS = new Set(["lampLit", "lampBulb", "flameTip", "flameCore", "neonA", "neonB", "garlandWarm", "moon", "microwaveLit", "fridgeLit", "screenLine", "ledGreen", "ledAmber", "ledBlue"]);
function drawSprite(p, sprite, x, bottom, glowOnly = false) {
  const top = bottom - sprite.h;
  sprite.rows.forEach((row, dy) => {
    let dx = 0;
    for (const ch of row) {
      const c = sprite.legend[ch];
      if (c && glowOnly && !(c.startsWith("@") && GLOW_COLORS.has(c.slice(1)))) {
        dx += 1;
        continue;
      }
      if (c)
        p(x + dx, top + dy, 1, 1, c.startsWith("@") ? P[c.slice(1)] : c);
      dx += 1;
    }
  });
}
function variantsFor(all, target) {
  return all.filter((v) => v.target === target);
}

// @plugin/editor/windows.ts
function hash3(...values) {
  let h = 2166136261;
  for (const v of values) {
    h ^= v;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function windowSeed(item) {
  return hash3(item.x, item.y, 977) % 1e5;
}
function windowOps(width, seed, frame) {
  const view = nightWindow(width, seed);
  const ops = [];
  const toggles = (k, rarity) => {
    const period = 30 + hash3(seed, k, 1) % 120;
    const phase = hash3(seed, k, 2) % period;
    const slot = Math.floor((frame + phase) / period);
    return hash3(seed, k, slot, 3) % rarity === 0;
  };
  view.lights.forEach(([x, y], k) => {
    if (toggles(k, 6))
      ops.push({ x, y, color: "cityDark", glow: false });
  });
  view.unlit.forEach(([x, y], k) => {
    if (toggles(k + 1000, 9))
      ops.push({ x, y, color: "cityLight", glow: true });
  });
  view.stars.forEach(([x, y], k) => {
    const beat = 2 + k % 3;
    if (hash3(seed, k, Math.floor(frame / beat), 4) % 6 === 0)
      ops.push({ x, y, color: "sky", glow: false });
  });
  const carCycle = 125 + hash3(seed, 9) % 175;
  const carT = (frame + hash3(seed, 10) % carCycle) % carCycle;
  const carLen = 12;
  if (carT < carLen) {
    const right = hash3(seed, 11) % 2 === 0;
    const span = width - 6;
    const pos = Math.round(carT / (carLen - 1) * span);
    const x = 3 + (right ? pos : span - pos);
    ops.push({ x, y: 12, color: "carHead", glow: true });
    const tail = right ? x - 1 : x + 1;
    if (tail >= 2 && tail < width - 2)
      ops.push({ x: tail, y: 12, color: "carTail", glow: true });
  }
  const planeCycle = 300 + hash3(seed, 12) % 600;
  const planeT = (frame + hash3(seed, 13) % planeCycle) % planeCycle;
  const planeLen = 40;
  if (planeT < planeLen) {
    const x = 2 + Math.round(planeT / (planeLen - 1) * (width - 5));
    const y = 5 + hash3(seed, 14) % 2;
    ops.push({ x, y, color: planeT % 4 < 2 ? "planeRed" : "planeWhite", glow: true });
  }
  return ops.filter((o) => o.x >= 2 && o.x < width - 2 && o.x % 16 !== 15 && o.x % 16 !== 0 && o.y >= 5 && o.y <= 12 && o.y !== 8);
}
function windowCover(win, furniture, paint) {
  const covered = new Set;
  const box = { x: win.x * T2, y: win.y * T2, w: win.w * T2, h: T2 };
  for (const item of furniture) {
    if (FURNITURE[item.type].mount !== "floor" || item.type === "rug")
      continue;
    const ib = { x: item.x * T2, y: item.y * T2 - FURNITURE_HEADROOM, w: item.w * T2, h: item.h * T2 + FURNITURE_HEADROOM };
    if (ib.x >= box.x + box.w || ib.x + ib.w <= box.x || ib.y >= box.y + box.h || ib.y + ib.h <= box.y)
      continue;
    const ox = item.x * T2 - box.x;
    const oy = item.y * T2 - box.y;
    paint((x, y, w, h) => {
      for (let yy = y;yy < y + h; yy += 1) {
        for (let xx = x;xx < x + w; xx += 1) {
          const lx = ox + xx;
          const ly = oy + yy;
          if (lx >= 0 && ly >= 0 && lx < box.w && ly < T2)
            covered.add(`${lx},${ly}`);
        }
      }
    }, item);
  }
  return covered;
}

// @plugin/editor/render.ts
function animalBox(v, sp) {
  return { x: Math.round(v.x * T2 + 8 - sp.w / 2), y: Math.round((v.y + 1) * T2 - 1 - sp.h + v.dy), w: sp.w, h: sp.h };
}
function animalBaseline(v, actorBaseline) {
  if (v.over)
    return (actorBaseline.get(v.over) ?? 0) + 0.2;
  return (v.y + 1) * T2 + (v.dy < 0 ? 0.3 : -0.3);
}
function drawAnimal(p, sp, coatId, pose, frame, facing) {
  const coat = sp.coats.find((c) => c.id === coatId) ?? sp.coats[0];
  const frames = framesOf(sp, pose);
  const rows = frames[frame % frames.length];
  rows.forEach((row, y) => {
    let x = 0;
    for (const ch of row) {
      const value = sp.sprites.legend[ch];
      const color = value ? legendColor(value, coat, P) : null;
      if (color)
        p(facing === "left" ? sp.w - 1 - x : x, y, 1, 1, color);
      x += 1;
    }
  });
}
function mailColor(type) {
  switch (type) {
    case "handoff":
      return P.mailHandoff;
    case "question":
      return P.mailQuestion;
    case "status":
      return P.mailStatus;
    case "worker_done":
      return P.mailDone;
    case "escalation":
      return P.mailEscalation;
    default:
      return P.mailOther;
  }
}
var MAX_INTERNS = 3;
function internSlots(seat, count) {
  const shown = Math.min(MAX_INTERNS, Math.max(0, count));
  const slots = Array.from({ length: shown }, (_, i) => ({ x: seat.x * T2 + 3 + i * (INTERN_W + 1), y: (seat.y + 1) * T2 + T2 - INTERN_H }));
  return { slots, more: Math.max(0, count - MAX_INTERNS) };
}
var BUBBLE_COLOR = {
  blocked: P.blocked,
  failed: P.blocked,
  waiting: P.waiting,
  needs: P.needsYou
};
var STATE_COLOR = {
  working: P.working,
  waiting: P.waiting,
  blocked: P.blocked,
  done: P.done,
  idle: P.idle
};
function actorBox(actor) {
  const px = Math.round(actor.x * T2);
  const py = Math.round(actor.y * T2);
  const settled = !actor.walking;
  const pose = actor.walking ? "walk" : actor.target.pose;
  if (settled && CHAIR_POSES.has(pose)) {
    return { x: px + 8, y: py + 16 - CHAR_H, w: CHAR_W, h: CHAR_H, pose };
  }
  if (settled && pose === "type") {
    const bottom = actor.target.facing === "up" ? py + 10 : py + 20;
    return { x: px + 8, y: bottom - CHAR_H, w: CHAR_W, h: CHAR_H, pose };
  }
  if (settled && pose === "sofa")
    return { x: px, y: py + 14 - CHAR_H, w: CHAR_W, h: CHAR_H, pose };
  return { x: px, y: py + 15 - CHAR_H, w: CHAR_W, h: CHAR_H, pose };
}

class Renderer {
  world;
  makeCanvas;
  chunks = new Map;
  wallStyleCache = null;
  get wallStyles() {
    this.wallStyleCache ??= new Map(this.world.rooms.map((room) => [room.id, room.wall]));
    return this.wallStyleCache;
  }
  sprites = new Map;
  theme = { floors: {} };
  looks = lookFor;
  resetCaches() {
    this.chunks.clear();
    this.sprites.clear();
    this.lightMaps.reset();
    this.shades.reset();
  }
  setTheme(theme) {
    this.theme = theme;
    this.resetCaches();
  }
  decor = null;
  species = new Map;
  setSpecies(list) {
    this.species = new Map(list.map((s) => [s.id, s]));
    this.sprites.clear();
  }
  hitAnimal(animals, wx, wy) {
    let best = null;
    for (const v of animals) {
      const sp = this.species.get(v.species);
      if (!sp)
        continue;
      const b = animalBox(v, sp);
      if (wx < b.x || wx >= b.x + b.w || wy < b.y || wy >= b.y + b.h)
        continue;
      if (!best || v.y > best.y)
        best = { id: v.id, y: v.y };
    }
    return best?.id ?? null;
  }
  setDecor(decor) {
    this.decor = decor;
    this.resetCaches();
  }
  paintFloor(p, room, kind, tx, ty) {
    const skin = room ? this.decor?.room(room, "floor") : null;
    if (!skin)
      return drawFloor(p, this.floorOf(kind), tx, ty);
    if (skin.sprite)
      return drawSprite(p, skin.sprite, 0, T2);
    withPalette(skin.palette, () => drawFloor(p, skin.base ?? kind, tx, ty));
  }
  setLooks(looks) {
    this.looks = looks;
  }
  drawables = [];
  wallLive;
  wallLights;
  wallLamps;
  lampState = { on: false, off: new Set, key: "", night: false };
  lightMaps = new LightCache;
  shades = new LightCache;
  get shadeBuilds() {
    return this.shades.builds;
  }
  scratch = new Map;
  get lightBuilds() {
    return this.lightMaps.builds;
  }
  pixelWidth;
  pixelHeight;
  constructor(world, makeCanvas) {
    this.world = world;
    this.makeCanvas = makeCanvas;
    this.pixelWidth = world.width * T2;
    this.pixelHeight = world.height * T2;
    this.wallLive = world.furniture.filter((item) => item.type === "clock" || item.type === "notice-board");
    this.wallLights = world.furniture.filter((item) => WALL_LIGHTS.has(item.type) && !STILL_GLOW.has(item.type));
    this.wallLamps = world.furniture.filter((item) => WALL_LIGHTS.has(item.type) && STILL_GLOW.has(item.type));
    for (const item of world.furniture) {
      if (item.type === "rug" || isWallItem(item))
        continue;
      this.drawables.push({
        kind: "furniture",
        item,
        baseline: (item.y + item.h) * T2 + ("onTop" in FURNITURE[item.type] ? 0.05 : 0),
        box: { x: item.x * T2, y: item.y * T2 - FURNITURE_HEADROOM, w: item.w * T2, h: item.h * T2 + FURNITURE_HEADROOM }
      });
    }
    for (const desk of world.desks) {
      this.drawables.push({
        kind: "chair",
        deskId: desk.id,
        facing: desk.facing,
        x: desk.seat.x * T2 + 8,
        y: desk.seat.y * T2,
        baseline: (desk.seat.y + 1) * T2 - 0.5,
        box: { x: desk.seat.x * T2 + 8, y: desk.seat.y * T2, w: T2, h: T2 }
      });
    }
  }
  get size() {
    return { width: this.pixelWidth, height: this.pixelHeight };
  }
  get chunkCount() {
    return this.chunks.size;
  }
  draw(ctx, frame) {
    const { camera, view } = frame;
    const lamps = frame.lamps ? { on: frame.lamps.on, off: frame.lamps.off, night: !!frame.lamps.night, key: `${frame.lamps.key ?? `${frame.lamps.on}|${[...frame.lamps.off].join(",")}`}|${frame.lamps.night ? "n" : ""}` } : { on: false, off: new Set, key: "", night: false };
    if (lamps.key !== this.lampState.key) {
      this.lampState = lamps;
      this.chunks.clear();
    }
    const z = camera.zoom;
    const o = origin(camera, view);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = P.void;
    ctx.fillRect(0, 0, view.width, view.height);
    const rect = visibleRect(camera, view);
    const size = CHUNK_TILES * T2;
    for (const { cx, cy } of visibleChunks(rect, this.world, T2)) {
      const chunk = this.chunk(cx, cy);
      ctx.drawImage(chunk, o.x + cx * size * z, o.y + cy * size * z, chunk.width * z, chunk.height * z);
    }
    const blitAt = (sprite, x, y) => ctx.drawImage(sprite, o.x + x * z, o.y + y * z, sprite.width * z, sprite.height * z);
    for (const item of this.wallLive) {
      const box = { x: item.x * T2, y: item.y * T2, w: item.w * T2, h: T2 };
      if (!intersects(box, rect))
        continue;
      if (item.type === "clock" && frame.clock) {
        const { hours, minutes } = frame.clock;
        blitAt(this.sprite(`h|${hours % 12}|${minutes}`, T2, T2, (p) => drawClockHands(p, hours, minutes)), box.x, box.y);
      } else if (item.type === "notice-board" && frame.notice) {
        const { waiting, working } = frame.notice;
        blitAt(this.sprite(`n|${waiting}|${working}`, item.w * T2, T2, (p) => drawNoticeNumbers(p, waiting, working)), box.x, box.y);
      }
    }
    const ambient = frame.ambientFrame ?? 0;
    for (const item of this.wallLights) {
      const box = wallLightBox(item);
      if (!intersects(box, rect))
        continue;
      blitAt(this.furnitureSprite(item, this.itemState(item, frame, ambient)), box.x, box.y);
    }
    const list = this.drawables.filter((d) => intersects(d.box, rect));
    const actorBaseline = new Map;
    for (const actor of frame.actors)
      actorBaseline.set(actor.key, (actor.y + 1) * T2);
    for (const view of frame.animals ?? []) {
      const sp = this.species.get(view.species);
      if (!sp)
        continue;
      const box = animalBox(view, sp);
      if (!intersects(box, rect))
        continue;
      const baseline = animalBaseline(view, actorBaseline);
      list.push({ kind: "animal", view, x: box.x, y: box.y, baseline, box });
    }
    for (const actor of frame.actors) {
      const box = actorBox(actor);
      if (!intersects(box, rect))
        continue;
      list.push({ kind: "actor", actor, baseline: (actor.y + 1) * T2, box });
    }
    const extraLabels = [];
    for (const group of frame.interns ?? []) {
      const { slots, more } = internSlots(group.seat, group.list.length);
      slots.forEach((slot, i) => {
        const box = { x: slot.x, y: slot.y, w: INTERN_W, h: INTERN_H };
        const it = group.list[i];
        if (intersects(box, rect))
          list.push({ kind: "intern", id: it.id, color: it.color, alpha: it.alpha, x: slot.x, y: slot.y + it.dy, baseline: (group.seat.y + 2) * T2 - 0.25, box, shirt: it.shirt, parent: it.parent });
      });
      if (more > 0 && slots.length) {
        const last = slots[slots.length - 1];
        extraLabels.push({ text: `+${more}`, x: last.x + INTERN_W + 2, y: last.y + INTERN_H / 2 });
      }
    }
    list.sort((a, b) => a.baseline - b.baseline);
    const blit = (sprite, x, y) => ctx.drawImage(sprite, o.x + x * z, o.y + y * z, sprite.width * z, sprite.height * z);
    for (const d of list) {
      if (d.kind === "furniture") {
        blit(this.furnitureSprite(d.item, this.itemState(d.item, frame, ambient)), d.box.x, d.box.y);
        if (d.item.type === "desk" && !frame.lighting)
          this.drawScreens(blit, d.item, frame, ambient);
      } else if (d.kind === "chair") {
        const desk = frame.desks.get(d.deskId);
        blit(this.chairSprite(d.deskId, d.facing, !!desk?.occupied), d.x, d.y);
      } else {
        const fig = this.figure(d, frame);
        if (fig.alpha < 1)
          ctx.globalAlpha = fig.alpha;
        blit(fig.canvas, fig.x, fig.y);
        ctx.globalAlpha = 1;
      }
    }
    if (frame.links?.length) {
      ctx.save();
      ctx.lineWidth = Math.max(2, Math.round(z * 0.75));
      ctx.setLineDash([4 * z, 2 * z]);
      for (const link of frame.links) {
        ctx.setLineDash(link.solid ? [] : [4 * z, 2 * z]);
        ctx.globalAlpha = 0.25 + 0.7 * link.alpha;
        ctx.strokeStyle = link.color;
        ctx.beginPath();
        ctx.moveTo(o.x + link.a.x * z, o.y + link.a.y * z);
        ctx.lineTo(o.x + link.b.x * z, o.y + link.b.y * z);
        ctx.stroke();
      }
      ctx.restore();
    }
    for (const env of frame.envelopes ?? []) {
      blit(this.sprite(`e|${env.color}`, ENVELOPE_W, ENVELOPE_H, (p) => drawEnvelope(p, env.color)), Math.round(env.x - ENVELOPE_W / 2), Math.round(env.y - ENVELOPE_H / 2));
      if (env.badge) {
        const text = env.badge;
        const size = envelopeCountSize(text);
        blit(this.sprite(`ec|${text}`, size.w, size.h, (p) => drawEnvelopeCount(p, text)), Math.round(env.x + ENVELOPE_W / 2 - 2), Math.round(env.y - ENVELOPE_H / 2 - size.h + 2));
      }
    }
    if (frame.entranceMark) {
      blit(this.bubbleSprite("?", P.idle), Math.round(frame.entranceMark.x - BUBBLE_W / 2), Math.round(frame.entranceMark.y - BUBBLE_H - 6));
    }
    if (frame.lighting)
      this.drawNight(ctx, frame, list, o, rect, ambient, blit);
    else if (frame.daylight?.tint) {
      ctx.save();
      ctx.globalAlpha = frame.daylight.tint.alpha;
      ctx.fillStyle = frame.daylight.tint.color;
      ctx.fillRect(0, 0, view.width, view.height);
      ctx.restore();
    }
    const heads = [];
    for (const d of list)
      if (d.kind === "actor")
        heads.push({ actor: d.actor, box: d.box });
    for (const { actor, box } of heads) {
      const label = frame.labels.get(actor.key);
      const bubble = actor.target.bubble;
      const placard = frame.placards?.get(actor.key);
      if (placard && label) {
        const px = actor.walking ? box.x + Math.floor((CHAR_W - PLACARD_W) / 2) : box.x + 6;
        const py = actor.walking ? box.y - PLACARD_H + 6 : box.y + 5 - PLACARD_H;
        blit(this.sprite(`pl|${placard.glyph}|${placard.color}`, PLACARD_W, PLACARD_H, (p) => drawPlacard(p, placard.glyph, placard.color)), px, py - frame.bobFrame);
        continue;
      }
      if (actor.target.reading && actor.target.pose !== "read" && !actor.walking) {
        blit(this.sprite(`e|${P.mailHandoff}`, ENVELOPE_W, ENVELOPE_H, (p) => drawEnvelope(p, P.mailHandoff)), box.x + Math.floor((CHAR_W - ENVELOPE_W) / 2), box.y - ENVELOPE_H - 1 - frame.bobFrame);
        continue;
      }
      if (!bubble || actor.walking || !label)
        continue;
      const sprite = this.bubbleSprite(bubbleGlyph(bubble), BUBBLE_COLOR[bubble]);
      blit(sprite, box.x + Math.floor((CHAR_W - BUBBLE_W) / 2) + 1, box.y - BUBBLE_H + 1 - frame.bobFrame);
    }
    for (const { actor, box } of heads) {
      if (!frame.labels.get(actor.key)?.needsYou)
        continue;
      blit(this.sprite("flag", FLAG_W, FLAG_H, drawFlag), box.x + CHAR_W - 1, box.y + 5);
    }
    if (extraLabels.length) {
      ctx.font = `bold ${Math.round(9 * frame.dpr)}px ui-monospace, "SF Mono", Menlo, monospace`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = P.tagText;
      for (const label of extraLabels)
        ctx.fillText(label.text, o.x + label.x * frame.camera.zoom, o.y + label.y * frame.camera.zoom);
    }
    if (frame.highlights?.length) {
      ctx.save();
      ctx.lineWidth = Math.max(2, Math.round(z / 2));
      ctx.setLineDash([3 * z, 2 * z]);
      for (const h of frame.highlights) {
        ctx.strokeStyle = h.color;
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = h.color;
        ctx.fillRect(o.x + h.x * T2 * z, o.y + h.y * T2 * z, h.w * T2 * z, h.h * T2 * z);
        ctx.globalAlpha = 1;
        ctx.strokeRect(o.x + h.x * T2 * z + 1, o.y + h.y * T2 * z + 1, h.w * T2 * z - 2, h.h * T2 * z - 2);
      }
      ctx.restore();
    }
    this.drawPlates(ctx, frame, o, rect);
    this.drawRoomLabels(ctx, frame, o, rect);
    this.drawNoticeCaptions(ctx, frame, o, rect);
    this.drawTags(ctx, frame, heads, o);
    for (const { actor, box } of heads) {
      const icon = frame.clouds?.get(actor.key);
      if (!icon)
        continue;
      blit(this.sprite(`cl|${icon}`, CLOUD_W, CLOUD_H, (p) => drawCloud(p, icon)), box.x + CHAR_W - 3, box.y - CLOUD_H + 1);
    }
  }
  drawPlates(ctx, frame, o, rect) {
    const z = frame.camera.zoom;
    if (!frame.plates?.length || z / frame.dpr < 1.5)
      return;
    const fontPx = Math.round(Math.min(10, 3 * z / frame.dpr + 2) * frame.dpr);
    ctx.font = `bold ${fontPx}px ui-monospace, "SF Mono", Menlo, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const plate of frame.plates) {
      if (!plate.text)
        continue;
      const box = { x: plate.seat.x * T2 - 16, y: (plate.seat.y - 1) * T2, w: 4 * T2, h: 3 * T2 };
      if (!intersects(box, rect))
        continue;
      const w = ctx.measureText(plate.text).width + 6 * frame.dpr;
      const h = fontPx + 4 * frame.dpr;
      let left;
      let cy;
      let back = P.gold;
      let ink = P.ink;
      if (plate.kind === "counter") {
        left = o.x + (plate.seat.x * T2 + 27) * z;
        cy = o.y + (plate.seat.y * T2 - 5) * z;
        back = P.tag;
        ink = P.tagText;
      } else if (plate.kind === "worker") {
        const mark = h;
        left = o.x + (plate.seat.x * T2 + 16) * z - (w + mark) / 2;
        cy = o.y + (plate.seat.y * T2 + 19) * z;
        ctx.fillStyle = plate.color ?? P.idle;
        ctx.fillRect(Math.round(left), Math.round(cy - h / 2), Math.round(mark), Math.round(h));
        left += mark;
        back = P.tag;
        ink = P.tagText;
      } else {
        left = o.x + (plate.seat.x * T2 + 7) * z - w;
        cy = o.y + (plate.seat.y * T2 - 5) * z;
      }
      ctx.fillStyle = back;
      ctx.fillRect(Math.round(left), Math.round(cy - h / 2), Math.round(w), Math.round(h));
      ctx.fillStyle = ink;
      ctx.fillText(plate.text, left + w / 2, cy + 0.5 * frame.dpr);
    }
  }
  drawRoomLabels(ctx, frame, o, rect) {
    const z = frame.camera.zoom;
    const fontPx = Math.max(9, Math.round(Math.min(13, 3 + z * 2.2) * frame.dpr) / frame.dpr) * frame.dpr;
    ctx.font = `bold ${Math.round(fontPx)}px ui-monospace, "SF Mono", Menlo, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const room of this.world.rooms) {
      const label = frame.roomLabels?.get(room.id) ?? room.label;
      if (!label)
        continue;
      const box = { x: room.x * T2, y: room.y * T2, w: room.w * T2, h: T2 };
      if (!intersects(box, rect))
        continue;
      const cx = o.x + (room.x * T2 + room.w * T2 / 2) * z;
      const cy = o.y + (room.y * T2 + 2) * z;
      const width = ctx.measureText(label).width + 10 * frame.dpr;
      const height = fontPx + 6 * frame.dpr;
      ctx.fillStyle = P.labelBack;
      ctx.fillRect(Math.round(cx - width / 2), Math.round(cy - height / 2), Math.round(width), Math.round(height));
      ctx.fillStyle = room.kind === "owner" ? P.gold : P.labelText;
      ctx.fillText(label, cx, cy + 0.5 * frame.dpr);
    }
  }
  drawNoticeCaptions(ctx, frame, o, rect) {
    const z = frame.camera.zoom;
    if (!frame.notice || z / frame.dpr < 3)
      return;
    ctx.font = `bold ${Math.round(9 * frame.dpr)}px ui-monospace, "SF Mono", Menlo, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    for (const item of this.wallLive) {
      if (item.type !== "notice-board")
        continue;
      const box = { x: item.x * T2, y: item.y * T2, w: item.w * T2, h: T2 };
      if (!intersects(box, rect))
        continue;
      const captions = [
        ["ждут тебя", 9],
        ["работают", 23]
      ];
      for (const [text, x] of captions) {
        const cx = o.x + (box.x + x) * z;
        const cy = o.y + (box.y + 4) * z;
        const w = ctx.measureText(text).width + 6 * frame.dpr;
        ctx.fillStyle = P.labelBack;
        ctx.fillRect(Math.round(cx - w / 2), Math.round(cy - 13 * frame.dpr), Math.round(w), Math.round(13 * frame.dpr));
        ctx.fillStyle = P.labelText;
        ctx.fillText(text, cx, cy - 1 * frame.dpr);
      }
    }
  }
  livesIn(rect, screens) {
    const box = (item) => ({ x: item.x * T2, y: item.y * T2 - FURNITURE_HEADROOM, w: item.w * T2, h: item.h * T2 + FURNITURE_HEADROOM });
    if (this.world.furniture.some((item) => ANIMATED.has(item.type) && intersects(box(item), rect)))
      return true;
    if (this.lampState.night && this.world.furniture.some((item) => item.type === "window" && item.view !== "inside" && intersects({ x: item.x * T2, y: item.y * T2, w: item.w * T2, h: T2 }, rect)))
      return true;
    if (!screens)
      return false;
    return this.world.desks.some((desk) => (screens.get(desk.id) ?? "off") !== "off" && intersects({ x: desk.x * T2, y: desk.y * T2 - FURNITURE_HEADROOM, w: 2 * T2, h: T2 + FURNITURE_HEADROOM }, rect));
  }
  drawTags(ctx, frame, heads, o) {
    const z = frame.camera.zoom;
    const fontPx = Math.round(10 * frame.dpr);
    const dot = 6 * frame.dpr;
    const pad = 4 * frame.dpr;
    const height = Math.round(fontPx + 5 * frame.dpr);
    const tags = [];
    for (const { actor, box } of heads) {
      const label = frame.labels.get(actor.key);
      if (!label)
        continue;
      const hovered = frame.hover === actor.key || frame.selected === actor.key;
      if (z / frame.dpr < 1 && !hovered)
        continue;
      ctx.font = `${hovered ? "bold " : ""}${fontPx}px ui-monospace, "SF Mono", Menlo, monospace`;
      const chip = label.needsYou ? `⚑${label.needsYou}` : null;
      const chipW = chip ? ctx.measureText(chip).width + pad * 2 : 0;
      const width = Math.round(ctx.measureText(label.name).width + dot + pad * 3 + chipW);
      const lift = frame.placards?.has(actor.key) ? PLACARD_H - 4 : actor.target.bubble && !actor.walking ? BUBBLE_H : 0;
      const cx = o.x + (box.x + CHAR_W / 2) * z;
      tags.push({
        x: Math.round(cx - width / 2),
        y: Math.round(o.y + (box.y - lift) * z - height - 2 * frame.dpr),
        w: width,
        h: height,
        text: label.name,
        state: label.state,
        hovered,
        chip
      });
    }
    const ys = stackTags(tags, Math.round(2 * frame.dpr));
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    tags.forEach((tag, i) => {
      const top = ys[i];
      ctx.font = `${tag.hovered ? "bold " : ""}${fontPx}px ui-monospace, "SF Mono", Menlo, monospace`;
      ctx.fillStyle = tag.hovered ? P.labelBack : P.tag;
      ctx.globalAlpha = tag.hovered ? 1 : 0.85;
      ctx.fillRect(tag.x, top, tag.w, tag.h);
      ctx.globalAlpha = 1;
      ctx.fillStyle = STATE_COLOR[tag.state];
      ctx.fillRect(tag.x + pad, Math.round(top + (tag.h - dot) / 2), dot, dot);
      ctx.fillStyle = P.tagText;
      ctx.fillText(tag.text, tag.x + pad * 2 + dot, top + tag.h / 2 + 0.5 * frame.dpr);
      if (tag.chip) {
        const chipW = ctx.measureText(tag.chip).width + pad * 2;
        const cx = tag.x + tag.w - chipW;
        ctx.fillStyle = P.needsYou;
        ctx.fillRect(Math.round(cx), top, Math.round(chipW), tag.h);
        ctx.fillStyle = P.ink;
        ctx.fillText(tag.chip, cx + pad, top + tag.h / 2 + 0.5 * frame.dpr);
      }
    });
  }
  chunk(cx, cy) {
    const key = `${cx},${cy}`;
    let canvas = this.chunks.get(key);
    if (canvas)
      return canvas;
    const tiles = CHUNK_TILES;
    const w = Math.min(tiles, this.world.width - cx * tiles) * T2;
    const h = Math.min(tiles, this.world.height - cy * tiles) * T2;
    canvas = this.makeCanvas(w, h);
    const ctx = canvas.getContext("2d");
    const x0 = cx * tiles;
    const y0 = cy * tiles;
    const paintAt = (ox, oy) => (x, y, pw, ph, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(ox + x, oy + y, pw, ph);
    };
    const W = this.world.width;
    const kind = (x, y) => x < 0 || y < 0 || x >= W || y >= this.world.height ? "void" : this.world.tiles[y * W + x];
    for (let ty = y0;ty < y0 + h / T2; ty += 1) {
      for (let tx = x0;tx < x0 + w / T2; tx += 1) {
        const i = ty * W + tx;
        const p = paintAt((tx - x0) * T2, (ty - y0) * T2);
        const tile = this.world.tiles[i];
        if (tile === "floor")
          this.paintFloor(p, this.world.roomAt[i], this.world.floors[i], tx, ty);
        else if (tile === "wall") {
          const room = kind(tx, ty + 1) === "floor" ? this.world.roomAt[(ty + 1) * W + tx] ?? "" : "";
          const skin = room ? this.decor?.room(room, "wall") : null;
          const style = skin?.base ?? (room ? this.wallStyles.get(room) : undefined);
          withPalette(skin?.palette, () => drawWall(p, kind(tx, ty + 1) === "floor", { n: kind(tx, ty - 1) === "floor", e: kind(tx + 1, ty) === "floor", w: kind(tx - 1, ty) === "floor" }, tx, style));
        } else if (tile === "door") {
          const door = this.world.doors.find((d) => d.x === tx && d.y === ty);
          const fi = door?.orientation === "v" ? ty * W + tx - 1 : (ty + 1) * W + tx;
          this.paintFloor(p, this.world.roomAt[fi], this.world.floors[fi] ?? "concrete", tx, ty);
          drawDoor(p, door?.orientation ?? "h", !!door?.owner);
        } else {
          p(0, 0, T2, T2, P.void);
        }
      }
    }
    const chunkBox = { x: x0 * T2, y: y0 * T2, w, h };
    for (const item of this.world.furniture) {
      if (item.type !== "rug" && !isWallItem(item) || WALL_LIGHTS.has(item.type) && !STILL_GLOW.has(item.type))
        continue;
      const box = { x: item.x * T2, y: item.y * T2, w: item.w * T2, h: item.h * T2 };
      if (!intersects(box, chunkBox))
        continue;
      const p = paintAt(box.x - chunkBox.x, box.y - chunkBox.y);
      if (item.type === "rug")
        this.paintItem(p, item, {}, 0);
      else if (WALL_LIGHTS.has(item.type))
        this.paintItem(p, item, { lit: this.lampState.on && !this.lampState.off.has(lightKey(item)) }, 0);
      else
        drawWallItem(p, item, { night: this.lampState.night, seed: windowSeed(item), ...this.windowView(item) });
    }
    this.chunks.set(key, canvas);
    return canvas;
  }
  sprite(key, w, h, paint) {
    let canvas = this.sprites.get(key);
    if (canvas)
      return canvas;
    canvas = this.makeCanvas(w, h);
    const ctx = canvas.getContext("2d");
    paint((x, y, pw, ph, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, pw, ph);
    });
    this.sprites.set(key, canvas);
    return canvas;
  }
  floorOf(kind) {
    return this.theme.floors[kind] ?? kind;
  }
  paintItem(p, original, state, top) {
    const skin = this.decor?.item(original) ?? null;
    paintSkinnedItem(p, skin ? original : this.variantOf(original), skin, state, top);
  }
  variantOf(item) {
    if (item.type === "rug" && this.theme.rug)
      return { ...item, variant: this.theme.rug };
    if ((item.type === "plant" || item.type === "big-plant") && this.theme.plant)
      return { ...item, variant: this.theme.plant === "cactus" ? "cactus" : undefined };
    return item;
  }
  furnitureSprite(original, state) {
    const item = this.variantOf(original);
    const skin = this.decor?.item(original)?.id ?? "";
    const f = (state.frame ?? 0) % 120;
    const flags = `${state.screenOn ? 1 : 0}${state.lit ? 1 : 0}${state.active ? 1 : 0}${state.glowOnly ? 1 : 0}`;
    const key = `f|${item.type}|${item.w}|${item.h}|${item.facing}|${item.variant ?? ""}|${skin}|${flags}|${state.papers ?? 0}|${f}`;
    return this.sprite(key, item.w * T2, item.h * T2 + FURNITURE_HEADROOM, (p) => this.paintItem(p, original, { ...state, frame: f }, FURNITURE_HEADROOM));
  }
  itemState(item, frame, ambient) {
    const desk = item.id ? frame.desks.get(item.id) : undefined;
    const key = lightKey(item);
    const lit = !!frame.lamps?.on && !frame.lamps.off.has(key);
    const active = APPLIANCES.has(item.type) && !!frame.using?.has(key);
    const still = STILL_UNLIT.has(item.type) && !lit || item.type === "microwave" && !active;
    return { screenOn: !!desk?.on, papers: desk?.papers ?? 0, frame: ANIMATED.has(item.type) && !still ? ambient : 0, lit, active };
  }
  drawScreens(blit, item, frame, ambient) {
    const kind = item.id ? frame.desks.get(item.id)?.screen ?? "off" : "off";
    if (kind === "off")
      return false;
    const f = Math.floor(ambient / 2) % SCREEN_FRAMES;
    for (const r of screenRects(item)) {
      blit(this.sprite(`scr|${kind}|${r.w}|${r.h}|${r.lid ? 1 : 0}|${f}`, r.w, r.h, (p) => drawScreen(p, kind, r.w, r.h, f, !!r.lid)), item.x * T2 + r.x, item.y * T2 + r.y);
    }
    return true;
  }
  figure(d, frame) {
    if (d.kind === "animal") {
      const v = d.view;
      const sp = this.species.get(v.species);
      return { canvas: this.sprite(`an|${v.species}|${v.coat}|${v.pose}|${v.frame}|${v.facing}`, sp.w, sp.h, (p) => drawAnimal(p, sp, v.coat, v.pose, v.frame, v.facing)), x: d.x, y: d.y, alpha: 1 };
    }
    if (d.kind === "intern") {
      const own = lookFor(d.id);
      const parent = d.parent ? this.looks(d.parent) : null;
      const look = internLook(own, parent, d.shirt);
      return { canvas: this.sprite(`i|${d.id}|${d.color}|${lookId(look)}`, INTERN_W, INTERN_H, (p) => drawIntern(p, look, d.color)), x: d.x, y: d.y, alpha: d.alpha };
    }
    const a = d.actor;
    const box = actorBox(a);
    const frameNo = box.pose === "walk" ? a.walkFrame : box.pose === "type" && !a.target.still ? frame.typingFrame : MOVING_POSES.has(box.pose) ? frame.restFrame ?? 0 : 0;
    return { canvas: this.characterSprite(a.key, box.pose, a.facing, frameNo), x: box.x, y: box.y, alpha: frame.alphas?.get(a.key) ?? 1 };
  }
  lightBitmaps(lighting, frame) {
    return this.lightMaps.get(lighting.key, () => {
      const field = lampField(this.world, lighting.lights);
      const still = this.makeCanvas(this.pixelWidth, this.pixelHeight);
      const sc = still.getContext("2d");
      const stillKeys = new Set;
      const windows = [];
      for (const item of this.world.furniture) {
        if (item.type === "window" && this.lampState.night && item.view !== "inside") {
          const seed = windowSeed(item);
          const cover = windowCover(item, this.world.furniture, (p, f) => this.paintItem(p, f, this.itemState(f, frame, 0), 0));
          const view = nightWindow(item.w * T2, seed);
          if (sc) {
            for (const [x, y] of view.stars)
              if (!cover.has(`${x},${y}`))
                sc.fillStyle = P.star, sc.fillRect(item.x * T2 + x, item.y * T2 + y, 1, 1);
            for (const [x, y] of view.lights)
              if (!cover.has(`${x},${y}`))
                sc.fillStyle = P.cityLight, sc.fillRect(item.x * T2 + x, item.y * T2 + y, 1, 1);
          }
          windows.push({ item, seed, cover, box: { x: item.x * T2, y: item.y * T2, w: item.w * T2, h: T2 } });
          continue;
        }
        if (!STILL_GLOW.has(item.type))
          continue;
        const state = this.itemState(item, frame, 0);
        if (!glows(item.type, state))
          continue;
        const box = WALL_LIGHTS.has(item.type) ? wallLightBox(item) : { x: item.x * T2, y: item.y * T2 - FURNITURE_HEADROOM, w: item.w * T2, h: item.h * T2 + FURNITURE_HEADROOM };
        sc?.drawImage(this.furnitureSprite(item, { ...state, glowOnly: true }), box.x, box.y);
        stillKeys.add(lightKey(item));
      }
      return { field, still, stillKeys, windows };
    });
  }
  windowView(item) {
    if (item.type !== "window" || item.view !== "inside")
      return {};
    const W = this.world.width;
    const i = (item.y - 1) * W + item.x + Math.floor(item.w / 2);
    return { inside: true, beyond: floorTone(item.y > 0 ? this.world.floors[i] : null) };
  }
  lightMap(lighting, field) {
    return this.shades.get(`${lighting.key}#${lighting.shadeKey}`, () => {
      const data = buildLightMap(this.world, lighting.levels, field, lighting.dark, lighting.lit);
      const canvas = this.makeCanvas(field.w, field.h);
      const c = canvas.getContext("2d");
      if (c && "createImageData" in c) {
        const image = c.createImageData(field.w, field.h);
        image.data.set(data);
        c.putImageData(image, 0, 0);
      }
      return { canvas, data };
    });
  }
  drawNight(ctx, frame, list, o, rect, ambient, blit) {
    const lighting = frame.lighting;
    const z = frame.camera.zoom;
    const maps = this.lightBitmaps(lighting, frame);
    const lit = this.lightMap(lighting, maps.field);
    const map = lit.canvas;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(map, o.x, o.y, maps.field.w * LIGHT_CELL * z, maps.field.h * LIGHT_CELL * z);
    ctx.globalCompositeOperation = "source-over";
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(maps.still, o.x, o.y, this.pixelWidth * z, this.pixelHeight * z);
    ctx.restore();
    const shining = [];
    for (const win of maps.windows) {
      if (!intersects(win.box, rect))
        continue;
      shining.push(win.box);
      for (const op of windowOps(win.box.w, win.seed, ambient)) {
        if (win.cover.has(`${op.x},${op.y}`))
          continue;
        ctx.fillStyle = op.glow ? WINDOW_COLOR[op.color]() : litColor(WINDOW_COLOR[op.color](), lit.data, maps.field.w, win.box.x + op.x, win.box.y + op.y);
        ctx.fillRect(o.x + (win.box.x + op.x) * z, o.y + (win.box.y + op.y) * z, z, z);
      }
    }
    for (const item of this.wallLamps)
      if (maps.stillKeys.has(lightKey(item)))
        shining.push(wallLightBox(item));
    for (const item of this.wallLights) {
      const box = wallLightBox(item);
      if (!intersects(box, rect))
        continue;
      const state = this.itemState(item, frame, ambient);
      if (!glows(item.type, state))
        continue;
      blit(this.furnitureSprite(item, { ...state, glowOnly: true }), box.x, box.y);
      shining.push(box);
    }
    for (const d of list) {
      if (d.kind === "furniture") {
        if (STILL_GLOW.has(d.item.type)) {
          if (maps.stillKeys.has(lightKey(d.item)))
            shining.push(d.box);
          continue;
        }
        if (d.item.type === "desk") {
          if (this.drawScreens(blit, d.item, frame, ambient))
            shining.push(d.box);
          continue;
        }
        if (!MAY_GLOW.has(d.item.type))
          continue;
        const state = this.itemState(d.item, frame, ambient);
        if (glows(d.item.type, state)) {
          blit(this.furnitureSprite(d.item, { ...state, glowOnly: true }), d.box.x, d.box.y);
          shining.push(d.box);
        }
      } else if (d.kind !== "chair" && shining.some((b) => intersects(b, d.box))) {
        this.shaded(ctx, this.figure(d, frame), map, blit);
      }
    }
  }
  shaded(ctx, fig, map, blit) {
    const w = fig.canvas.width;
    const h = fig.canvas.height;
    let tmp = this.scratch.get(`${w}x${h}`);
    if (!tmp) {
      tmp = this.makeCanvas(w, h);
      this.scratch.set(`${w}x${h}`, tmp);
    }
    const c = tmp.getContext("2d");
    if (!c || !("clearRect" in c))
      return;
    const k = LIGHT_CELL;
    c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, w, h);
    c.imageSmoothingEnabled = false;
    c.drawImage(fig.canvas, 0, 0);
    c.imageSmoothingEnabled = true;
    c.globalCompositeOperation = "multiply";
    c.drawImage(map, fig.x / k, fig.y / k, w / k, h / k, 0, 0, w, h);
    c.globalCompositeOperation = "destination-in";
    c.imageSmoothingEnabled = false;
    c.drawImage(fig.canvas, 0, 0);
    c.globalCompositeOperation = "source-over";
    if (fig.alpha < 1)
      ctx.globalAlpha = fig.alpha;
    blit(tmp, fig.x, fig.y);
    ctx.globalAlpha = 1;
  }
  chairSprite(deskId, facing, occupied) {
    const desk = this.world.desks.find((d) => d.id === deskId);
    const skin = desk ? this.decor?.item(deskChair(desk)) ?? null : null;
    return this.sprite(`c|${facing}|${occupied ? 1 : 0}|${skin?.id ?? ""}`, T2, T2, (p) => {
      if (skin?.sprite)
        return drawSprite(p, skin.sprite, Math.floor((T2 - skin.sprite.w) / 2), T2);
      withPalette(skin?.palette, () => drawDeskChair(p, facing, occupied));
    });
  }
  characterSprite(key, pose, facing, frame) {
    const look = this.looks(key);
    const id = lookId(look);
    return this.sprite(`a|${key}|${id}|${pose}|${facing}|${frame}`, CHAR_W, CHAR_H, (p) => drawCharacter(p, look, pose, facing, frame));
  }
  bubbleSprite(glyph, color) {
    return this.sprite(`b|${glyph}|${color}`, BUBBLE_W, BUBBLE_H, (p) => drawBubble(p, glyph, color));
  }
  hit(actors, wx, wy) {
    let best = null;
    for (const actor of actors) {
      const box = actorBox(actor);
      if (wx < box.x + 2 || wx >= box.x + box.w - 2 || wy < box.y || wy >= box.y + box.h)
        continue;
      const baseline = (actor.y + 1) * T2;
      if (!best || baseline > best.baseline)
        best = { key: actor.key, baseline };
    }
    return best?.key ?? null;
  }
}
function stackTags(tags, gap) {
  const order = tags.map((_, i) => i).sort((a, b) => tags[b].y - tags[a].y || tags[a].x - tags[b].x);
  const placed = [];
  const ys = tags.map((tag) => tag.y);
  for (const i of order) {
    const tag = { ...tags[i] };
    for (let moved = true;moved; ) {
      moved = false;
      for (const other of placed) {
        if (intersects({ ...tag, h: tag.h + gap }, other) || intersects(tag, { ...other, h: other.h + gap })) {
          tag.y = other.y - tag.h - gap;
          moved = true;
        }
      }
    }
    placed.push(tag);
    ys[i] = tag.y;
  }
  return ys;
}
function paintSkinnedItem(p, original, skin, state, top) {
  if (skin?.sprite)
    return drawSprite(p, skin.sprite, Math.floor((original.w * T2 - skin.sprite.w) / 2), top + original.h * T2, !!state.glowOnly);
  const item = skin ? { ...original, variant: skin.base ?? original.variant } : original;
  withPalette(skin?.palette, () => drawFurniture((x, y, w, h, c) => p(x, y + top, w, h, c), item, state));
}
function paintSkinnedTile(p, skin, tx, ty) {
  if (skin.target === "floor") {
    if (skin.sprite)
      return drawSprite(p, skin.sprite, 0, T2);
    return withPalette(skin.palette, () => drawFloor(p, skin.base ?? "wood", tx, ty));
  }
  withPalette(skin.palette, () => drawWall(p, true, { n: false, e: false, w: false }, tx, skin.base ?? "plain"));
}
function deskChair(desk) {
  return { type: "chair", room: desk.room, x: desk.seat.x, y: desk.seat.y, w: 1, h: 1, facing: desk.facing };
}
function isWallItem(item) {
  return FURNITURE[item.type].mount === "wall";
}
var WINDOW_COLOR = {
  cityDark: () => P.cityDark,
  cityLight: () => P.cityLight,
  sky: () => P.sky,
  carHead: () => P.cityLight,
  carTail: () => P.markerRed,
  planeRed: () => P.markerRed,
  planeWhite: () => P.white
};
function litColor(color, map, cellsW, x, y) {
  const i = (Math.floor(y / LIGHT_CELL) * cellsW + Math.floor(x / LIGHT_CELL)) * 4;
  const n = parseInt(color.slice(1), 16);
  const f = (v, c) => Math.round(v * (map[i + c] ?? 255) / 255);
  return `rgb(${f(n >> 16 & 255, 0)}, ${f(n >> 8 & 255, 1)}, ${f(n & 255, 2)})`;
}
var WALL_LIGHTS = new Set(["wall-lamp", "garland", "neon-sign"]);
var MAY_GLOW = new Set(["candles", "garland", "neon-sign", "server-rack", "aquarium", "microwave", "coffee-machine", "fridge"]);
var STILL_GLOW = new Set(["floor-lamp", "wall-lamp", "desk-lamp", "night-light", "ceo-desk", "device-stand"]);
var STILL_UNLIT = new Set(["candles", "garland", "neon-sign"]);
function wallLightBox(item) {
  return { x: item.x * T2, y: item.y * T2 - FURNITURE_HEADROOM, w: item.w * T2, h: T2 + FURNITURE_HEADROOM };
}

// @plugin/editor/panel.ts
var NO_DATA = "нет данных";
var TRAINEE_LINGER = 10 * 60000;
function traineesView(list, observed, now) {
  if (list === null || list === undefined)
    return { kind: "none", text: NO_DATA };
  if (!observed)
    return { kind: "none", text: "субагенты не наблюдаются" };
  if (list.length === 0)
    return { kind: "none", text: "стажёров нет" };
  return {
    kind: "list",
    list: list.map((t) => ({
      label: t.label,
      state: t.live ? INTERN_LABELS[t.state] ?? t.state : `закончил · уйдёт через ${formatDuration(Math.max(0, TRAINEE_LINGER - (now - (t.endedAt ?? now))))}`,
      hint: [t.model ? `модель: ${t.model}` : "", t.tool ? `инструмент: ${t.tool}` : ""].filter(Boolean).join(" · "),
      live: t.live
    }))
  };
}
var ITEM_LABELS = {
  needs_you: "Needs you",
  in_progress: "В работе",
  planned: "Запланировано",
  done: "Готово",
  canceled: "Отменено"
};
var ITEM_ORDER = ["needs_you", "in_progress", "planned", "done", "canceled"];
var INTERN_LABELS = {
  working: "работает",
  blocked: "ждёт разрешения",
  waiting: "ждёт ответа",
  done: "закончил",
  idle: "простаивает",
  unknown: NO_DATA
};
function internColor(state) {
  return state === "unknown" ? P.idle : STATE_COLOR[state];
}
function buildPanel(desk, extras, chat, now, seatingRole) {
  const bot = extras?.bots[desk.key];
  const agent = desk.agents.length ? desk.agents.join(", ") : bot?.agent ?? NO_DATA;
  const rule = ruleFor(desk.state, { needsYou: bot?.items?.needsYou ?? 0, failed: desk.failed });
  const chatView = chat === "loading" ? { kind: "loading" } : chat === null ? { kind: "none", text: NO_DATA } : chat.ok ? { kind: "ok", title: chat.title, lastSaid: chat.lastSaid || NO_DATA, ago: chat.at ? formatDuration(now - chat.at) : null, chats: chat.chats } : { kind: "none", text: chat.reason };
  const interns = !bot || bot.interns === null ? { kind: "none", text: NO_DATA } : bot.interns.length === 0 ? { kind: "none", text: "сотрудников нет" } : {
    kind: "list",
    list: bot.interns.map((i) => ({
      name: i.name,
      agent: i.agent ?? NO_DATA,
      state: INTERN_LABELS[i.state],
      color: internColor(i.state),
      live: i.live
    }))
  };
  const items = !bot || bot.items === null ? { kind: "none", text: NO_DATA } : {
    kind: "ok",
    rows: Object.entries(bot.items.counts).filter(([, n]) => n > 0).sort(([a], [b]) => rank(a) - rank(b)).map(([status, count]) => ({ label: ITEM_LABELS[status] ?? status, count, highlight: status === "needs_you" })),
    needsYouTitles: bot.items.needsYouTitles
  };
  return {
    key: desk.key,
    name: desk.name,
    role: seatingRole ?? desk.role,
    agent,
    status: { label: rule.label, color: STATE_COLOR[desk.state], since: desk.since === null ? null : formatDuration(now - desk.since) },
    chats: desk.sessions,
    chat: chatView,
    interns,
    trainees: traineesView(bot ? bot.trainees ?? null : null, bot?.traineesObserved ?? false, now),
    items,
    readAgo: extras && extras.at > 0 ? formatDuration(now - extras.at) : null,
    readError: extras?.error ?? null
  };
}
function rank(status) {
  const i = ITEM_ORDER.indexOf(status);
  return i < 0 ? ITEM_ORDER.length : i;
}
var buttonStyle = `min-width:28px;height:26px;border:0;border-radius:4px;background:${P.tag};color:${P.tagText};font:inherit;cursor:pointer`;

// @plugin/editor/daylight.ts
function phaseAt(hour) {
  const h = (Math.floor(hour) % 24 + 24) % 24;
  if (h >= 6 && h < 10)
    return "morning";
  if (h >= 10 && h < 17)
    return "day";
  if (h >= 17 && h < 22)
    return "evening";
  return "night";
}
var PHASES = {
  morning: { label: "утро", sky: { sky: "#f4c8a8", glass: "#d9b8c6", glassHi: "#fff1e2" }, tint: { color: "#ffb36b", alpha: 0.06 }, lamps: false },
  day: { label: "день", sky: {}, tint: null, lamps: false },
  evening: { label: "вечер", sky: { sky: "#e0855a", glass: "#7a5a8a", glassHi: "#ffd2a0" }, tint: { color: "#3a2050", alpha: 0.18 }, lamps: true, dark: { color: "#9a8cb4", alpha: 1 }, lit: { color: "#fff4e6", alpha: 1 } },
  night: { label: "ночь", sky: { sky: "#0b1032", glass: "#10173f", glassHi: "#f4f0c8" }, tint: { color: "#0a1030", alpha: 0.38 }, lamps: true, dark: { color: "#2e3268", alpha: 1 }, lit: { color: "#fff0da", alpha: 1 } }
};

class Daylight {
  hourNow;
  now;
  checkedAt = -Infinity;
  phase;
  constructor(hourNow, now) {
    this.hourNow = hourNow;
    this.now = now;
    this.phase = phaseAt(hourNow());
    this.checkedAt = now();
  }
  check() {
    if (this.now() - this.checkedAt < 60000)
      return false;
    this.checkedAt = this.now();
    const next = phaseAt(this.hourNow());
    if (next === this.phase)
      return false;
    this.phase = next;
    return true;
  }
  get look() {
    return PHASES[this.phase];
  }
}

// @plugin/editor/mailview.ts
var TYPE_RU = {
  handoff: "передача",
  question: "вопрос",
  status: "статус",
  worker_done: "готово",
  escalation: "эскалация",
  decision: "решение"
};
function typeName(type) {
  return TYPE_RU[type] ?? type;
}
function endRef(party) {
  if (party.kind === "bot")
    return `bot:${party.key}`;
  if (party.kind === "intern")
    return `intern:${party.key}:${party.workerId}`;
  if (party.kind === "owner")
    return "owner";
  if (party.kind === "system")
    return null;
  return "outside";
}
function addressKind(address) {
  if (address.startsWith("run:"))
    return "Run, чьи задачи не взял ни один бот этого офиса";
  if (/^(dispatch:)?ctx_/.test(address))
    return "сотрудник не из этого офиса";
  if (address.startsWith("orca:"))
    return "сама Orca";
  if (/^(term|structworker)_/.test(address))
    return "терминал не из этого офиса";
  if (address.startsWith("orca_session_id:"))
    return "чат не из этого офиса";
  if (/^(ssh|runtime):/.test(address))
    return "другой компьютер";
  return "внешний адрес";
}
function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
function hitSegment(segments, p, tolerance) {
  let best = -1;
  let bestD = tolerance;
  segments.forEach((s, i) => {
    const d = distanceToSegment(p, s.a, s.b);
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}
function hitPoint(points, p, tolerance) {
  let best = -1;
  let bestD = tolerance;
  points.forEach((q, i) => {
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}
function mailTooltip(m) {
  const lines = [`${m.from} → ${m.to} · ${typeName(m.type)}`];
  if (m.subject)
    lines.push(m.subject);
  for (const address of m.unknown)
    lines.push(`адрес не опознан: ${addressKind(address)}`);
  return lines;
}
var LEGEND_TYPES = ["handoff", "question", "status", "worker_done", "escalation"];

// @plugin/engine/workers.ts
var WORKER_LINGER_MS = 10 * 60000;
var WORKER_DESKS_KEY = "workerDesks";
var isWorkerDesk = (desk) => desk.roomKind === "team";
function presentWorkers(workers, now) {
  return workers.filter((w) => w.live || w.since !== null && now - w.since < WORKER_LINGER_MS);
}
function parseWorkerDesks(raw) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return {};
  const out = {};
  for (const [k, v] of Object.entries(raw))
    if (typeof v === "string")
      out[k] = v;
  return out;
}
function assignWorkerDesks(workers, desks, stored, pinned = {}) {
  const byId = new Map(desks.map((d) => [d.id, d]));
  const taken = new Set;
  const seats = new Map;
  for (const w of workers) {
    const desk = byId.get(pinned[w.id] ?? "");
    if (desk && !taken.has(desk.id)) {
      seats.set(w.id, desk);
      taken.add(desk.id);
    }
  }
  for (const w of workers) {
    if (seats.has(w.id))
      continue;
    const desk = byId.get(stored[w.id] ?? "");
    if (desk && !taken.has(desk.id)) {
      seats.set(w.id, desk);
      taken.add(desk.id);
    }
  }
  const overflow = [];
  for (const w of workers) {
    if (seats.has(w.id))
      continue;
    const desk = desks.find((d) => !taken.has(d.id));
    if (!desk) {
      overflow.push(w.id);
      continue;
    }
    seats.set(w.id, desk);
    taken.add(desk.id);
  }
  const next = {};
  for (const [id, desk] of seats)
    next[id] = desk.id;
  return { seats, overflow, stored: next };
}
var workerKey = (id) => `w:${id}`;
function workerTarget(worker, desk) {
  const bubble = worker.state === "blocked" ? "blocked" : worker.state === "waiting" ? "waiting" : null;
  return { place: "desk", x: desk.seat.x, y: desk.seat.y, facing: desk.facing, pose: "type", bubble, slot: `desk:${desk.id}`, still: !worker.live };
}
function workerLabels(names, max = 10) {
  const out = new Map;
  const unique = [...new Set(names)];
  let prefix = "";
  if (unique.length > 1) {
    let common = unique[0];
    for (const n of unique)
      while (!n.startsWith(common))
        common = common.slice(0, -1);
    const cut = Math.max(common.lastIndexOf("-"), common.lastIndexOf("_"), common.lastIndexOf("/"));
    prefix = cut >= 0 ? common.slice(0, cut + 1) : "";
  }
  for (const name of unique) {
    let label = prefix && name.length > prefix.length ? name.slice(prefix.length) : name;
    if ([...label].length > max)
      label = `…${[...label].slice(-(max - 1)).join("")}`;
    out.set(name, label);
  }
  return out;
}

// tools/office/office.ts
var FADE_STEPS = 3;
function shadeOf(levels, targets, steps = FADE_STEPS) {
  const out = new Map;
  for (const [room, v] of levels) {
    const target = targets.get(room);
    out.set(room, target === undefined || v === target ? v : Math.round(v * steps) / steps);
  }
  const key = [...out].map(([room, v]) => `${room}:${Math.round(v * 64)}`).sort().join(",");
  return { levels: out, key };
}
async function startOffice(env) {
  const { document, window, canvas, orca, fetch, requestAnimationFrame, setInterval, matchMedia, ResizeObserver } = env;
  const ctx = canvas.getContext("2d");
  const row = () => {
    const r = {
      items: [],
      prepend: (...b) => {
        for (const x of b)
          x.isConnected = true;
        r.items.unshift(...b);
        env.changed();
      },
      append: (...b) => {
        for (const x of b)
          x.isConnected = true;
        r.items.push(...b);
        env.changed();
      }
    };
    return r;
  };
  const ui = {
    hud: { rows: [] },
    hint: { text: "колесо/тачпад — двигать · ⌘/Ctrl+колесо или щипок — масштаб · тянуть мышью · F — весь офис", shown: true },
    tooltip: null,
    notice: null,
    debug: null,
    pinBanner: null,
    panel: null,
    journal: null,
    legend: null,
    controls: row(),
    top: row(),
    zoom: "",
    cursor: "grab"
  };
  const controls = ui.controls;
  function button(label, title, action) {
    let text = label;
    const style = new Proxy({}, {
      set(target, key, value) {
        if (target[key] !== value) {
          target[key] = value;
          env.changed();
        }
        return true;
      }
    });
    return {
      get textContent() {
        return text;
      },
      set textContent(value) {
        if (value === text)
          return;
        text = value;
        env.changed();
      },
      title,
      style,
      isConnected: false,
      click: action
    };
  }
  const zoomLabel = {
    set textContent(text) {
      ui.zoom = text;
      env.changed();
    }
  };
  controls.append(button("−", "Уменьшить (−)", () => zoomBy(-1)), button("+", "Увеличить (+)", () => zoomBy(1)), button("Весь офис", "Вместить весь офис (F)", () => fit()));
  const followButton = button("Следить: выкл", "Камера едет к последнему реальному событию; любой ввод выключает", () => toggleFollow());
  controls.prepend(followButton);
  const journalButton = button("Журнал", "Журнал офиса: последние 50 сообщений между ботами (только метаданные)", () => toggleJournal());
  const legendButton = button("Легенда", "Что значат цвета, линии и конверты", () => toggleLegend());
  const overflowButton = button("Без стола", "Сотрудники, которым не хватило столов в «Командах и отделах»", () => openPanel("overflow"));
  overflowButton.style.display = "none";
  ui.top.append(journalButton, legendButton, overflowButton);
  let world = null;
  let renderer = null;
  let pins = emptyPins();
  let botMemory = {};
  let seatingLoaded = false;
  let storageNote = null;
  let botDeskIds = new Map;
  let pinning = null;
  let pinConfirm = null;
  let species = [];
  let animalChoices = {};
  let zoo = null;
  let animalErrors = [];
  let life = null;
  const reading = new Reading;
  let lifeOn = true;
  const LIFE_STORAGE_KEY = "life";
  let baseTargets = new Map;
  let drawnAmbient = -1;
  let drawnChat = -1;
  let bots = null;
  let targets = new Map;
  const cast = new Cast;
  let camera = { x: 0, y: 0, zoom: 2 };
  let view = { width: 1, height: 1 };
  let userMoved = false;
  let hover = null;
  let pointer = null;
  let debugOn = false;
  let extras = null;
  let selected = null;
  let chat = null;
  let seatsByKey = new Map;
  let lastEvent = "";
  let mail = null;
  const fx = new Effects;
  const follow = new Follow;
  const feed = new MailFeed;
  let journalOpen = false;
  let previousStates = new Map;
  let workers = [];
  let workerSeats = new Map;
  let workerOverflow = [];
  let storedWorkerDesks = {};
  let settled = false;
  let mailHover = null;
  let legendOpen = false;
  const storage = orca.storage ?? null;
  const looks = new AppearanceStore(storage);
  let themes = [DEFAULT_THEME];
  let theme = DEFAULT_THEME;
  let themeErrors = [];
  let packs = [];
  let characters = new Map;
  let variants = new Map(builtinVariants().map((v) => [v.id, v]));
  let decor = emptyDecor();
  let decorating = false;
  let decorTarget = null;
  let decorNote = null;
  const hourNow = () => {
    const pinned = globalThis.__pixelOfficeHour;
    return typeof pinned === "number" ? pinned : new Date().getHours();
  };
  const daylight = new Daylight(hourNow, () => Date.now());
  let editingLook = null;
  let lookSaved = null;
  const scheduler = new Scheduler({
    requestFrame: (cb) => requestAnimationFrame(cb),
    setInterval: (cb, ms) => setInterval(cb, ms),
    clearInterval: (handle) => clearInterval(handle)
  }, draw, () => {
    const now = Date.now();
    const walked = cast.tick();
    const flying = advanceMailTo(now);
    const petted = zoo && visible() ? zoo.tick(now, botViews()) : false;
    let moved = false;
    if (renderer) {
      const next = follow.step(camera, view, renderer.size);
      if (next) {
        camera = next;
        zoomLabel.textContent = `${camera.zoom}×`;
        moved = true;
      }
    }
    const due = Math.min(lifeOn && visible() ? life?.nextAt() ?? Infinity : Infinity, reading.nextAt(now));
    const routed = now >= due ? retarget(now) : false;
    const ambient = ambientWanted() && Math.floor(now / AMBIENT_MS) !== drawnAmbient;
    const chat = lifeOn && visible() && Math.floor(now / (CHAT_TURN_MS / 5)) !== drawnChat && hasResting();
    const fading = daylight.look.lamps && roomLights.moving();
    return walked || flying || moved || routed || ambient || chat || petted || fading;
  }, () => cast.animating() || fx.animating(Date.now()) || follow.moving() || daylight.look.lamps && roomLights.moving() || ambientWanted() || lifeOn && visible() && hasRoutines() || reading.nextAt(Date.now()) < Infinity || !!zoo && visible() && zoo.moving(), () => prepareFrame());
  function homes() {
    const out = new Map;
    if (!world)
      return out;
    for (const [key, id] of botDeskIds) {
      const desk = world.desks.find((d) => d.id === id);
      if (desk && isBotPlace(desk))
        out.set(key, desk.room);
    }
    return out;
  }
  function botViews() {
    return cast.views().filter((v) => !v.key.startsWith("w:")).map((v) => ({ key: v.key, x: v.x, y: v.y, walking: v.walking }));
  }
  function visible() {
    return document.visibilityState !== "hidden";
  }
  function hasRoutines() {
    return [...targets.values()].some((t) => t.routine);
  }
  function hasResting() {
    return [...targets.values()].some((t) => t.routine === "rest");
  }
  function retarget(now = Date.now()) {
    if (!world)
      return false;
    const bots = new Map([...baseTargets].filter(([k]) => !k.startsWith("w:")));
    const planned = lifeOn && life ? life.plan(bots, now, homes()) : bots;
    const views = new Map(cast.views().map((v) => [v.key, v]));
    const next = reading.apply(planned, views, now);
    for (const [k, t] of baseTargets)
      if (k.startsWith("w:"))
        next.set(k, t);
    for (const [k, stop] of harnessStops) {
      const t = next.get(k);
      if (t)
        next.set(k, { ...t, x: stop.x, y: stop.y, facing: stop.facing, pose: "stand", doing: stop.doing, routine: "rest" });
    }
    targets = next;
    const changed = cast.sync(world, targets, { snap: !settled });
    if (changed)
      scheduler.invalidate();
    return changed;
  }
  async function loadJson(name) {
    const tries = [];
    try {
      tries.push(new URL(`../office/${name}`, import.meta.url).href);
    } catch {}
    tries.push(`../office/${name}`, `office/${name}`, `/office/${name}`);
    let lastError = "";
    for (const url of tries) {
      try {
        const response = await fetch(url);
        if (response.ok)
          return await response.json();
        lastError = `${url}: HTTP ${response.status}`;
      } catch (error) {
        lastError = `${url}: ${error.message}`;
      }
    }
    throw new Error(`не удалось прочитать office/${name} (${lastError})`);
  }
  async function loadOffice() {
    const raw = await loadJson("map.json");
    const parsed = parseMap(raw);
    if (!parsed.world) {
      showNotice(`Карта office/map.json с ошибками:

${parsed.errors.map((e) => `• ${e}`).join(`
`)}`);
      return;
    }
    world = parsed.world;
    renderer = new Renderer(world, (w, h) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c;
    });
    zoo = new Zoo(world);
    try {
      const loadedAnimals = await loadSpecies((file) => loadJson(`animals/${file}`), new Set(Object.keys(BASE_PALETTE)));
      species = loadedAnimals.species;
      animalErrors = loadedAnimals.errors;
    } catch (error) {
      animalErrors = [error.message];
    }
    try {
      animalChoices = parseAnimalChoices(storage ? await storage.get(ANIMALS_STORAGE_KEY) : null);
    } catch {
      animalChoices = {};
    }
    renderer.setSpecies(species);
    zoo.sync(species, animalChoices, Date.now());
    life = new Life(world);
    await loadSeating();
    storage?.onDidChange?.((change) => {
      if (change.key === PINS_KEY || change.key === BOT_SEATS_KEY)
        loadSeating().then(apply);
    });
    renderer.setLooks((key) => lookOf(looks.get(key), key, characters));
    await looks.load();
    const loaded = await loadPacks((file) => loadJson(`skins/${file}`));
    packs = loaded.packs;
    characters = new Map(packs.flatMap((pack) => pack.characters).map((c) => [c.id, c]));
    themes = packs.flatMap((pack) => pack.theme ? [pack.theme] : []);
    if (!themes.length)
      themes = [DEFAULT_THEME];
    themeErrors = loaded.errors;
    themeErrors.push(...setAccessories(packs.flatMap((pack) => pack.accessories)));
    try {
      const icons = parseAgentIcons(await loadJson("agents.json"));
      setAgentIcons(icons.set);
      themeErrors.push(...icons.errors);
    } catch {}
    variants = new Map([...builtinVariants(), ...packs.flatMap((pack) => pack.variants)].map((v) => [v.id, v]));
    try {
      decor = parseDecor(storage ? await storage.get(DECOR_STORAGE_KEY) : null, new Set(variants.keys()));
    } catch {
      decor = emptyDecor();
    }
    renderer.setDecor(decorLookup());
    let stored = null;
    try {
      stored = storage ? await storage.get(THEME_STORAGE_KEY) : null;
    } catch {}
    theme = pickTheme(themes, stored);
    try {
      lifeOn = storage ? await storage.get(LIFE_STORAGE_KEY) !== false : true;
    } catch {
      lifeOn = true;
    }
    updateLifeButton();
    try {
      storedWorkerDesks = parseWorkerDesks(storage ? await storage.get(WORKER_DESKS_KEY) : null);
    } catch {
      storedWorkerDesks = {};
    }
    buildThemeSelect();
    applyLook();
    resize();
    apply();
  }
  async function loadSeating() {
    try {
      if (storage) {
        pins = parsePins(await storage.get(PINS_KEY));
        botMemory = parseDeskMap(await storage.get(BOT_SEATS_KEY));
        storageNote = null;
      } else
        storageNote = "хранилище плагина недоступно: места держатся до закрытия вкладки";
    } catch {
      storageNote = "хранилище плагина не ответило: места держатся до закрытия вкладки";
    }
    seatingLoaded = true;
  }
  async function savePins(next) {
    pins = next;
    apply();
    try {
      await storage?.set(PINS_KEY, serializePins(next));
    } catch {
      storageNote = "не удалось сохранить закрепление: оно держится до закрытия вкладки";
      updatePanel();
    }
  }
  function applyLook() {
    applyPalette(theme, daylight.look.sky);
    renderer?.setTheme({ floors: theme.floors, rug: theme.furniture.rug, plant: theme.furniture.plant });
    document.documentElement.style.background = P.void;
    updateHud();
    scheduler.invalidate();
  }
  const lifeButton = button("Жизнь", "Боты без дела гуляют по офису, ждущие ходят с табличкой у двери CEO. Только анимация, без токенов", () => void toggleLife());
  async function toggleLife() {
    lifeOn = !lifeOn;
    updateLifeButton();
    retarget();
    scheduler.wake();
    try {
      await storage?.set(LIFE_STORAGE_KEY, lifeOn);
    } catch {}
  }
  function updateLifeButton() {
    lifeButton.textContent = lifeOn ? "Жизнь: вкл" : "Жизнь: выкл";
    lifeButton.style.background = lifeOn ? P.working : P.tag;
    lifeButton.style.color = lifeOn ? P.ink : P.tagText;
    if (!lifeButton.isConnected)
      controls.prepend(lifeButton);
  }
  const themeButton = button("Тема", "Сменить тему офиса (office/themes/*.json)", () => void nextTheme());
  async function nextTheme() {
    const i = themes.findIndex((t) => t.id === theme.id);
    theme = themes[(i + 1) % themes.length] ?? DEFAULT_THEME;
    buildThemeSelect();
    applyLook();
    try {
      await storage?.set(THEME_STORAGE_KEY, theme.id);
    } catch {}
  }
  function buildThemeSelect() {
    themeButton.textContent = `Тема: ${theme.name}`;
    if (!themeButton.isConnected)
      controls.prepend(themeButton);
  }
  function apply() {
    if (!world || !bots || !seatingLoaded) {
      scheduler.invalidate();
      return;
    }
    const roles = Object.fromEntries(bots.filter((bot) => bot.role).map((bot) => [bot.key, bot.role]));
    const seated = assignBotSeats(bots.map((bot) => bot.key), world.desks, pins.bots, botMemory, Math.random, roles);
    const seats = seated.seats;
    if (JSON.stringify(seated.memory) !== JSON.stringify(botMemory)) {
      botMemory = seated.memory;
      storage?.set(BOT_SEATS_KEY, botMemory).catch(() => {});
    }
    seatsByKey = new Map([...seats].map(([key, desk]) => [key, desk ? desk.seat : null]));
    botDeskIds = new Map([...seats].map(([key, desk]) => [key, desk ? desk.id : null]));
    const botTargets = planTargets(world, bots.map((bot) => ({ key: bot.key, state: bot.state, desk: seats.get(bot.key) ?? null, ...signals(bot) })), baseTargets);
    placeWorkers(new Set([...seats.values()].filter((d) => d !== null).map((d) => d.id)));
    baseTargets = new Map(botTargets);
    for (const w of workers) {
      const desk = workerSeats.get(w.id);
      if (desk)
        baseTargets.set(workerKey(w.id), workerTarget(w, desk));
    }
    const bases = new Map([...baseTargets].filter(([k]) => !k.startsWith("w:")));
    targets = reading.apply(new Map(lifeOn && life ? life.plan(bases, Date.now(), homes()) : bases), new Map(cast.views().map((v) => [v.key, v])), Date.now());
    for (const [k, t] of baseTargets)
      if (k.startsWith("w:"))
        targets.set(k, t);
    for (const bot of bots) {
      const before = previousStates.get(bot.key);
      const target = targets.get(bot.key);
      if (before !== undefined && before !== bot.state && target)
        follow.event({ x: target.x * 16 + 8, y: target.y * 16 });
    }
    previousStates = new Map(bots.map((bot) => [bot.key, bot.state]));
    const entrance = world.spots.find((spot) => spot.kind === "entrance") ?? null;
    if (cast.sync(world, targets, { snap: !settled, spawn: (key) => key.startsWith("w:") && entrance ? entrance : null }))
      scheduler.invalidate();
    scheduler.wake();
    updateHud();
    updateTooltip();
    updatePanel();
  }
  function placeWorkers(botDesks) {
    if (!world || !bots || !extras)
      return;
    const all = bots.flatMap((bot) => (extras?.bots[bot.key]?.interns ?? []).map((i) => ({ id: i.id, name: i.name, parentKey: bot.key, agent: i.agent, state: i.state, live: i.live, since: i.since, subagents: i.subagents ?? [], subagentsObserved: i.subagentsObserved ?? false })));
    workers = presentWorkers(all, Date.now());
    const subs = new Map;
    for (const w of workers)
      for (const sa of w.subagents ?? [])
        subs.set(`${w.id}#${sa.id}`, { key: workerKey(w.id), color: STATE_COLOR.working, live: sa.live });
    for (const bot of bots)
      for (const sa of extras?.bots[bot.key]?.trainees ?? [])
        subs.set(`bot:${bot.key}#${sa.id}`, { key: bot.key, color: STATE_COLOR.working, live: sa.live });
    fx.syncInterns(subs, Date.now());
    const free = world.desks.filter((d) => isWorkerDesk(d) && !botDesks.has(d.id));
    const assigned = assignWorkerDesks(workers, free, storedWorkerDesks, pins.workers);
    workerSeats = assigned.seats;
    workerOverflow = assigned.overflow;
    overflowButton.style.display = workerOverflow.length ? "inline-block" : "none";
    overflowButton.textContent = `Без стола: +${workerOverflow.length}`;
    if (JSON.stringify(assigned.stored) !== JSON.stringify(storedWorkerDesks)) {
      storedWorkerDesks = assigned.stored;
      storage?.set(WORKER_DESKS_KEY, storedWorkerDesks).catch(() => {});
    }
  }
  function signals(bot) {
    return { needsYou: extras?.bots[bot.key]?.items?.needsYou ?? 0, failed: bot.failed };
  }
  function show(office) {
    bots = office.desks;
    hideNotice();
    apply();
  }
  function labels() {
    const out = new Map;
    for (const bot of bots ?? [])
      out.set(bot.key, { name: bot.name, state: bot.state, needsYou: extras?.bots[bot.key]?.items?.needsYou ?? 0 });
    return out;
  }
  function draw() {
    const prepared = preparedAt;
    preparedAt = null;
    if (!renderer || !world) {
      ctx.fillStyle = P.void;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const now = prepared ?? Date.now();
    if (prepared === null && advanceMailTo(now))
      scheduler.wake();
    const actors = cast.views();
    const byKey = new Map((bots ?? []).map((bot) => [bot.key, bot]));
    const desks = new Map;
    for (const actor of actors) {
      if (actor.walking || !CHAIR_POSES.has(actor.target.pose))
        continue;
      const desk = world.desks.find((d) => d.seat.x === actor.target.x && d.seat.y === actor.target.y);
      if (desk)
        desks.set(desk.id, { occupied: true, on: false, papers: 0 });
    }
    for (const actor of actors) {
      if (actor.walking || actor.target.place !== "desk")
        continue;
      const bot = byKey.get(actor.key);
      const on = bot?.state === "working";
      desks.set(actor.target.slot.slice("desk:".length), { occupied: true, on, papers: on ? paperSheets(bot.since, now) : 0 });
    }
    const screens = screenKinds(actors);
    lastScreens = screens;
    for (const [id, screen] of screens) {
      const desk = desks.get(id);
      desks.set(id, { occupied: desk?.occupied ?? false, on: desk?.on ?? false, papers: desk?.papers ?? 0, screen });
    }
    const using = appliancesInUse(world, actors);
    const clockNow = new Date(now);
    const pinned = globalThis.__pixelOfficeHour;
    renderer.draw(ctx, {
      camera,
      view,
      actors,
      labels: labels(),
      desks,
      typingFrame: cast.typingFrame(),
      restFrame: cast.restFrame(),
      bobFrame: cast.bobFrame(),
      dpr: window.devicePixelRatio || 1,
      hover,
      selected,
      alphas: new Map(workers.filter((w) => !w.live).map((w) => [workerKey(w.id), 0.45])),
      links: [...linkViews(now), ...parentLinks()],
      interns: traineeGroups(now),
      envelopes: envelopeViews(now),
      entranceMark: unknownAtEntrance() ? pointOf("outside") : null,
      daylight: { tint: daylight.look.tint, lamps: daylight.look.lamps },
      lighting: lightingNow(screens, using, actors, now),
      lamps: { on: daylight.look.lamps, off: new Set(decor.off), key: `${daylight.look.lamps}|${decor.off.join(",")}`, night: daylight.phase === "night" },
      using,
      ambientFrame: Math.floor(now / AMBIENT_MS),
      clock: { hours: typeof pinned === "number" ? pinned : clockNow.getHours(), minutes: clockNow.getMinutes() },
      notice: noticeNumbers(),
      animals: zoo ? zoo.views(now, Math.floor(now / AMBIENT_MS)) : [],
      roomLabels: roomLabels(),
      placards: placards(actors),
      clouds: lifeOn ? chatClouds(actors.map((a) => ({ key: a.key, x: a.x, y: a.y, resting: a.target.routine === "rest" && !a.walking })), now) : new Map,
      highlights: [...pinHighlights(), ...decorHighlights()],
      plates: [
        ...freePlates(),
        ...(bots ?? []).flatMap((bot) => {
          const seat = seatsByKey.get(bot.key);
          const text = looks.get(bot.key).plate;
          return seat && text ? [{ seat, text, kind: "plate" }] : [];
        }),
        ...(bots ?? []).flatMap((bot) => {
          const seat = seatsByKey.get(bot.key);
          const n = workers.filter((w) => w.parentKey === bot.key && w.live).length;
          return seat && n ? [{ seat, text: employees(n), kind: "counter" }] : [];
        }),
        ...workers.flatMap((w) => {
          const desk = workerSeats.get(w.id);
          const n = (w.subagents ?? []).filter((s) => s.live).length;
          return desk && n ? [{ seat: desk.seat, text: trainees(n), kind: "counter" }] : [];
        }),
        ...workers.flatMap((w) => {
          const desk = workerSeats.get(w.id);
          return desk ? [{ seat: desk.seat, text: shortName(w.name), kind: "worker", color: parentColor(w.parentKey) }] : [];
        })
      ]
    });
    drawnAmbient = Math.floor(now / AMBIENT_MS);
    drawnChat = Math.floor(now / (CHAT_TURN_MS / 5));
    if (debugOn)
      updateDebug();
    scheduler.wake();
  }
  function placards(actors) {
    const out = new Map;
    if (!lifeOn)
      return out;
    for (const a of actors)
      if (a.target.routine === "wait" && a.target.bubble)
        out.set(a.key, { glyph: bubbleGlyph(a.target.bubble), color: BUBBLE_COLOR[a.target.bubble] });
    return out;
  }
  function noticeNumbers() {
    return noticeCounts((bots ?? []).map((bot) => ({ state: bot.state, ...signals(bot) })));
  }
  function roomLabels() {
    const out = new Map;
    if (!world)
      return out;
    const close = camera.zoom / (window.devicePixelRatio || 1) >= 2;
    for (const room of world.rooms) {
      const places = world.desks.filter((d) => d.room === room.id && isBotPlace(d)).map((desk) => {
        const who = occupantOf(desk.id, botDeskIds);
        return { name: who ? bots?.find((b) => b.key === who)?.name ?? who : null, pinned: !!who && pins.bots[who] === desk.id };
      });
      if (!places.length)
        continue;
      const label = placesLabel(room, places, close);
      if (label)
        out.set(room.id, label);
    }
    return out;
  }
  function freePlates() {
    if (!world)
      return [];
    return world.desks.filter((d) => d.roomKind === "specialists" && !occupantOf(d.id, botDeskIds)).map((d) => ({ seat: d.seat, text: "Свободно", kind: "plate" }));
  }
  const AMBIENT_MS = 200;
  const reducedMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function ambientWanted() {
    return !!renderer && !reducedMotion && visible() && renderer.livesIn(visibleRect(camera, view), lastScreens);
  }
  let lastScreens = new Map;
  function screenKinds(actors) {
    const out = new Map;
    if (!world)
      return out;
    const atDesk = new Map;
    for (const a of actors)
      if (!a.walking && a.target.place === "desk")
        atDesk.set(a.target.slot.slice("desk:".length), a.key);
    const byDesk = new Map(world.desks.map((d) => [d.id, d]));
    const put = (deskId, key, working, role) => {
      const desk = byDesk.get(deskId);
      if (!desk)
        return;
      out.set(deskId, screenOf({ working: working && atDesk.get(deskId) === key, owned: true, role, office: roomScreen(world, desk.room), key: deskId }));
    };
    for (const bot of bots ?? []) {
      const id = botDeskIds.get(bot.key);
      if (id)
        put(id, bot.key, bot.state === "working", bot.role);
    }
    for (const w of workers) {
      const desk = workerSeats.get(w.id);
      if (desk)
        put(desk.id, workerKey(w.id), w.live && w.state === "working", "");
    }
    return out;
  }
  const harnessStops = new Map;
  const lightLists = new LightCache;
  const roomLights = new RoomLights;
  function lightingNow(screens, using, people, now) {
    const look = daylight.look;
    if (!world || !look.lamps || !look.dark || !look.lit)
      return null;
    const targets = roomTargets(world, occupiedRooms(world, people));
    roomLights.set(targets, now);
    const lit = [...screens].filter(([, k]) => k !== "off").map(([d, k]) => `${d}=${k}`).sort();
    const looks = Object.entries(decor.items).map(([k, v]) => `${k}=${v}`).sort();
    const key = [daylight.phase, theme.id, look.dark.color, look.dark.alpha, decor.off.join(","), looks.join(","), lit.join(","), [...using].sort().join(",")].join("|");
    const off = new Set(decor.off);
    const lights = lightLists.get(key, () => collectLights(world, {
      on: true,
      off,
      using,
      screens,
      look: (item) => {
        const v = variants.get(decor.items[itemKey(item)] ?? "");
        return v ? { variant: v.base, light: v.light } : null;
      }
    }));
    const shade = shadeOf(roomLights.now, targets);
    return { key, shadeKey: `${daylight.phase}|${shade.key}`, dark: look.dark, lit: look.lit, levels: shade.levels, lights };
  }
  if (globalThis.__pixelOfficeHarness) {
    globalThis.__pixelOfficeState = () => {
      const o = origin(camera, view);
      const dpr = window.devicePixelRatio || 1;
      const at = (x, y) => ({ sx: (o.x + x * 16 * camera.zoom) / dpr, sy: (o.y + y * 16 * camera.zoom) / dpr });
      return {
        animals: (zoo?.views(Date.now(), 0) ?? []).map((v) => ({ ...v, ...at(v.x + 0.5, v.y + 0.5), room: world?.roomAt[Math.round(v.y) * world.width + Math.round(v.x)] })),
        bots: cast.views().map((v) => ({ key: v.key, walking: v.walking, pose: v.target.pose, doing: v.target.doing, reading: v.target.reading, ...at(v.x + 0.5, v.y), room: world?.roomAt[Math.round(v.y) * world.width + Math.round(v.x)] })),
        zoom: camera.zoom / dpr
      };
    };
    globalThis.__pixelOfficeSend = (key, x, y, doing = "у техники") => {
      harnessStops.set(key, { x, y, facing: "up", doing });
      retarget();
      scheduler.wake();
    };
    globalThis.__pixelOfficeDraw = draw;
    globalThis.__pixelOfficeBench = (n = 200) => {
      const times = [];
      for (let i = 0;i < n; i += 1) {
        const start = performance.now();
        draw();
        times.push(performance.now() - start);
      }
      times.sort((a, b) => a - b);
      const avg = times.reduce((s, t) => s + t, 0) / times.length;
      const start = performance.now();
      for (let i = 0;i < n; i += 1) {
        draw();
        ctx.getImageData(0, 0, 1, 1);
      }
      const flushed = (performance.now() - start) / n;
      const r = (v) => Math.round(v * 1000) / 1000;
      return { n, avg: r(avg), p95: r(times[Math.floor(n * 0.95)]), flushed: r(flushed) };
    };
  }
  document.addEventListener("visibilitychange", () => {
    if (visible())
      retarget();
    scheduler.wake();
  });
  function decorLookup() {
    return {
      room: (room, part) => variants.get(decor.rooms[room]?.[part] ?? "") ?? null,
      item: (item) => variants.get(decor.items[itemKey(item)] ?? "") ?? null
    };
  }
  const decorButton = button("Оформление", "Поменять пол и стены комнат, вид мебели и людей (пакеты скинов)", () => toggleDecorating());
  controls.prepend(decorButton);
  function toggleDecorating() {
    decorating = !decorating;
    decorTarget = null;
    if (decorating) {
      stopPinning();
      selected = null;
      editingLook = null;
    }
    decorButton.style.background = decorating ? P.working : P.tag;
    decorButton.style.color = decorating ? P.ink : P.tagText;
    updatePanel();
    updateHud();
    scheduler.invalidate();
  }
  function dressable() {
    if (!world)
      return [];
    return [...world.furniture.filter((f) => FURNITURE[f.type].mount === "floor" || SWITCHABLE.has(f.type)), ...world.desks.map(deskChair)];
  }
  function decorAt(point) {
    if (!world)
      return null;
    let best = null;
    let rug = null;
    for (const item of dressable()) {
      const onWall = FURNITURE[item.type].mount === "wall";
      const tall = item.type === "rug" || item.type === "pet-bed" || onWall ? 0 : 12;
      if (point.x < item.x * 16 || point.x >= (item.x + item.w) * 16 || point.y < item.y * 16 - tall || point.y >= (item.y + item.h) * 16)
        continue;
      if (item.type === "rug")
        rug = item;
      else if (!best || item.y + item.h > best.y + best.h || item.y + item.h === best.y + best.h && "onTop" in FURNITURE[item.type])
        best = item;
    }
    const pick = best ?? rug;
    if (pick)
      return { kind: "item", item: pick };
    const tx = Math.floor(point.x / 16);
    const ty = Math.floor(point.y / 16);
    const room = world.roomAt[ty * world.width + tx];
    return room && world.tiles[ty * world.width + tx] === "floor" ? { kind: "room", room } : null;
  }
  const THING_NAMES = {
    desk: "стол",
    chair: "кресло",
    armchair: "кресло",
    sofa: "диван",
    loveseat: "диванчик",
    rug: "ковёр",
    "server-rack": "серверная стойка",
    aquarium: "аквариум",
    plant: "растение",
    "big-plant": "большое растение",
    bookshelf: "книжный шкаф",
    "coffee-machine": "кофемашина",
    "water-cooler": "кулер",
    trophy: "кубок",
    flowers: "цветы",
    boxes: "коробки",
    "ceo-desk": "стол CEO",
    "coffee-table": "журнальный столик",
    "floor-lamp": "торшер",
    "wall-lamp": "бра",
    "desk-lamp": "настольная лампа",
    candles: "свечи",
    garland: "гирлянда",
    "neon-sign": "неоновая вывеска",
    "night-light": "ночник",
    microwave: "микроволновка",
    fridge: "холодильник",
    "device-stand": "стенд устройств"
  };
  async function saveDecor(next) {
    decor = next;
    renderer?.setDecor(decorLookup());
    scheduler.invalidate();
    updatePanel();
    try {
      await storage?.set(DECOR_STORAGE_KEY, serializeDecor(next));
      decorNote = storage ? null : "хранилище плагина недоступно: оформление держится до закрытия вкладки";
    } catch {
      decorNote = "не удалось сохранить оформление: держится до закрытия вкладки";
    }
    updatePanel();
  }
  function packName(id) {
    return id === "builtin" ? "встроено" : packs.find((p) => p.id === id)?.name ?? id;
  }
  function animalRows() {
    return species.flatMap((sp) => sp.instances.map((it) => ({ id: it.id, name: it.name, species: sp.name, on: !animalChoices[it.id]?.off })));
  }
  async function saveAnimals(next) {
    animalChoices = next;
    zoo?.sync(species, animalChoices, Date.now());
    scheduler.invalidate();
    scheduler.wake();
    updatePanel();
    try {
      await storage?.set(ANIMALS_STORAGE_KEY, animalChoices);
    } catch {
      decorNote = "не удалось сохранить: держится до закрытия вкладки";
    }
  }
  function decorPanelHtml() {
    if (!world || !decorTarget)
      return { kind: "decorHint", animals: animalRows() };
    if (decorTarget.kind === "animal") {
      const id = decorTarget.id;
      const sp = species.find((x) => x.instances.some((i) => i.id === id));
      const it = sp?.instances.find((i) => i.id === id);
      if (!sp || !it)
        return { kind: "decorHint", animals: animalRows() };
      const coat = animalChoices[id]?.coat ?? it.coat;
      return { kind: "animal", id, name: it.name, species: sp.name, on: !animalChoices[id]?.off, coats: sp.coats.map((c) => ({ id: c.id, name: c.name, selected: c.id === coat })) };
    }
    const all = [...variants.values()];
    const option = (current) => (v) => ({ id: v.id, name: v.name, pack: packName(v.pack), selected: v.id === current });
    if (decorTarget.kind === "room") {
      const target = decorTarget;
      const room = world.rooms.find((r) => r.id === target.room);
      const chosen = decor.rooms[room.id] ?? {};
      const sections = [
        { part: "floor", label: "Пол", options: variantsFor(all, "floor").map(option(chosen.floor)), isDefault: !chosen.floor },
        { part: "wall", label: "Стены", options: variantsFor(all, "wall").map(option(chosen.wall)), isDefault: !chosen.wall }
      ];
      return { kind: "decor", title: room.label || room.id, subtitle: "комната: пол и стены", sections, note: decorNote };
    }
    const item = decorTarget.item;
    const current = decor.items[itemKey(item)];
    const options = variantsFor(all, item.type);
    const same = dressable().filter((f) => f.type === item.type);
    const name = THING_NAMES[item.type] ?? item.type;
    return {
      kind: "decor",
      title: name[0].toUpperCase() + name.slice(1),
      subtitle: `${world.rooms.find((r) => r.id === item.room)?.label ?? item.room} · ${options.length ? `вариантов: ${options.length}` : "вариантов в пакетах пока нет"}`,
      sections: [{ part: "item", label: "Вид", options: options.map(option(current)), isDefault: !current }],
      all: same.length > 1 ? { label: name, count: same.length } : null,
      light: SWITCHABLE.has(item.type) ? { on: !decor.off.includes(itemKey(item)) } : null,
      note: decorNote
    };
  }
  function paintDecorPreviews() {
    const model = ui.panel;
    const animalCanvases = model.kind === "animal" ? (model.coats ?? []).map((coat) => ({ canvas: env.preview(`animal:${model.id}:${coat.id}`, 48, 48), id: model.id, coat: coat.id })) : [];
    const variantCanvases = model.kind === "decor" ? (model.sections ?? []).flatMap((sec) => sec.options.map((o) => ({ canvas: env.preview(`variant:${o.id}`, 48, 48), id: o.id }))) : [];
    for (const { canvas, id: animalId, coat } of animalCanvases) {
      const sp = species.find((x) => x.instances.some((i) => i.id === animalId));
      const c = canvas.getContext("2d");
      if (!sp || !c)
        continue;
      c.imageSmoothingEnabled = false;
      const k = Math.max(1, Math.floor(44 / Math.max(sp.w, sp.h)));
      const ox = Math.floor((48 - sp.w * k) / 2);
      const oy = Math.floor((48 - sp.h * k) / 2);
      drawAnimal((x, y, w, h, color) => {
        c.fillStyle = color;
        c.fillRect(ox + x * k, oy + y * k, w * k, h * k);
      }, sp, coat, "sit", 0, "right");
    }
    for (const { canvas, id: variantId } of variantCanvases) {
      const v = variants.get(variantId);
      const c = canvas.getContext("2d");
      if (!v || !c)
        continue;
      c.imageSmoothingEnabled = false;
      c.clearRect(0, 0, 48, 48);
      const paintAt = (ox, oy, k = 1) => (x, y, w, h, color) => {
        c.fillStyle = color;
        c.fillRect(ox + x * k, oy + y * k, w * k, h * k);
      };
      if (v.target === "floor")
        for (let y = 0;y < 3; y += 1)
          for (let x = 0;x < 3; x += 1)
            paintSkinnedTile(paintAt(x * 16, y * 16), v, x, y);
      else if (v.target === "wall")
        for (let x = 0;x < 3; x += 1)
          paintSkinnedTile(paintAt(x * 16, 16), v, x, 0);
      else if (decorTarget?.kind === "item") {
        const item = decorTarget.item;
        const w = item.w * 16;
        const h = item.h * 16 + 20;
        const k = Math.max(1, Math.floor(Math.min(48 / w, 48 / h)));
        paintSkinnedItem(paintAt(Math.floor((48 - w * k) / 2), Math.floor((48 - h * k) / 2), k), item, v, { screenOn: true }, 20);
      }
    }
  }
  function decorHighlights() {
    if (!decorating || !decorTarget || !world)
      return [];
    if (decorTarget.kind === "room") {
      const r = world.rooms.find((x) => x.id === decorTarget.room);
      return [{ x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2, color: P.working }];
    }
    if (decorTarget.kind === "animal") {
      const id = decorTarget.id;
      const v = zoo?.views(Date.now(), 0).find((a) => a.id === id);
      return v ? [{ x: Math.round(v.x), y: Math.round(v.y), w: 1, h: 1, color: P.working }] : [];
    }
    const it = decorTarget.item;
    return [{ x: it.x, y: it.y, w: it.w, h: it.h, color: P.working }];
  }
  function pinPlaces(kind) {
    if (!world)
      return [];
    if (kind === "bots")
      return world.desks.filter(isBotPlace);
    const botDesks = new Set([...botDeskIds.values()].filter(Boolean));
    return world.desks.filter((d) => isWorkerDesk(d) && !botDesks.has(d.id));
  }
  function seatsOf(kind) {
    if (kind === "bots")
      return botDeskIds;
    return new Map(workers.map((w) => [w.id, workerSeats.get(w.id)?.id ?? null]));
  }
  function placeTitle(deskId) {
    if (!deskId || !world)
      return "без места";
    const desk = world.desks.find((d) => d.id === deskId);
    const room = desk && world.rooms.find((r) => r.id === desk.room);
    if (!desk || !room)
      return deskId;
    if (desk.roomKind === "specialists")
      return `место ${world.desks.filter((d) => d.room === room.id).indexOf(desk) + 1} в «${room.label}»`;
    return isBotPlace(desk) ? `«${room.label}»` : `стол ${deskId.split(".").pop()} в «${room.label}»`;
  }
  function whoName(kind, who) {
    if (kind === "bots")
      return bots?.find((b) => b.key === who)?.name ?? who;
    return workers.find((w) => w.id === who)?.name ?? who;
  }
  function pinChoices() {
    if (!pinning)
      return [];
    const { kind, who } = pinning;
    const seats = seatsOf(kind);
    return pinPlaces(kind).map((desk) => {
      const occupant = occupantOf(desk.id, seats, who);
      return {
        desk: desk.id,
        title: placeTitle(desk.id),
        mine: seats.get(who) === desk.id,
        occupant: occupant ? whoName(kind, occupant) : null,
        occupantPinned: occupant ? pins[kind][occupant] === desk.id : false
      };
    });
  }
  function pickArea(kind, desk) {
    if (kind === "bots") {
      const room = world.rooms.find((r) => r.id === desk.room);
      return { x: room.x + 1, y: room.y + 1, w: room.w - 2, h: room.h - 2 };
    }
    return { x: desk.x, y: Math.min(desk.y, desk.seat.y), w: 2, h: 2 };
  }
  function pinHighlights() {
    if (!pinning || !world)
      return [];
    const choices = new Map(pinChoices().map((c) => [c.desk, c]));
    return pinPlaces(pinning.kind).map((desk) => {
      const c = choices.get(desk.id);
      const color = c?.mine ? P.done : c?.occupant ? P.waiting : P.working;
      return { ...pickArea(pinning.kind, desk), color };
    });
  }
  function pickAt(point) {
    if (!pinning || !world)
      return null;
    const tx = Math.floor(point.x / 16);
    const ty = Math.floor(point.y / 16);
    for (const desk of pinPlaces(pinning.kind)) {
      const a = pickArea(pinning.kind, desk);
      if (tx >= a.x && ty >= a.y && tx < a.x + a.w && ty < a.y + a.h)
        return desk.id;
    }
    return null;
  }
  function startPinning(kind, who) {
    pinning = { kind, who };
    pinConfirm = null;
    updatePanel();
    updateHud();
    scheduler.invalidate();
  }
  function stopPinning() {
    if (!pinning)
      return;
    pinning = null;
    pinConfirm = null;
    updatePanel();
    updateHud();
    scheduler.invalidate();
  }
  function choosePlace(deskId) {
    if (!pinning)
      return;
    const { kind, who } = pinning;
    const occupant = occupantOf(deskId, seatsOf(kind), who);
    if (occupant) {
      pinConfirm = { desk: deskId, occupant };
      updatePanel();
      return;
    }
    pinning = null;
    savePins(pin(pins, kind, who, deskId));
  }
  function confirmSwap() {
    if (!pinning || !pinConfirm)
      return;
    const { kind, who } = pinning;
    const from = seatsOf(kind).get(who) ?? null;
    const next = swap(pins, kind, who, pinConfirm.desk, pinConfirm.occupant, from);
    pinning = null;
    pinConfirm = null;
    savePins(next);
  }
  function placeView(kind, who) {
    const desk = seatsOf(kind).get(who) ?? null;
    return { title: placeTitle(desk), pinned: !!desk && pins[kind][who] === desk, pinnedElsewhere: !!pins[kind][who] && pins[kind][who] !== desk, kind, note: storageNote };
  }
  function traineeGroups(now) {
    const out = [];
    for (const bot of bots ?? []) {
      const id = botDeskIds.get(bot.key);
      const desk = id && world ? world.desks.find((d) => d.id === id) : undefined;
      if (!desk)
        continue;
      const list = fx.internsOf(bot.key).flatMap((sid) => {
        const look = fx.internLook(sid, now);
        return look ? [{ id: `${bot.key}|${sid}`, color: look.color, alpha: look.alpha, dy: look.dy, shirt: lookOf(looks.get(bot.key), bot.key, characters).shirt, parent: bot.key }] : [];
      });
      if (list.length)
        out.push({ key: bot.key, seat: desk.facing === "up" ? { x: desk.seat.x, y: desk.seat.y + 1 } : { x: desk.x, y: desk.y }, list });
    }
    for (const w of workers) {
      const desk = workerSeats.get(w.id);
      if (!desk)
        continue;
      const key = workerKey(w.id);
      const list = fx.internsOf(key).flatMap((id) => {
        const look = fx.internLook(id, now);
        return look ? [{ id: `${key}|${id}`, color: look.color, alpha: look.alpha, dy: look.dy, shirt: lookOf(looks.get(key), key, characters).shirt, parent: key }] : [];
      });
      if (list.length)
        out.push({ key, seat: { x: desk.seat.x, y: desk.seat.y + 1 }, list });
    }
    return out;
  }
  function shortName(name) {
    return workerLabels(workers.map((w) => w.name)).get(name) ?? name;
  }
  function parentColor(key) {
    return lookOf(looks.get(key), key, characters).shirt;
  }
  function parentLinks() {
    const out = [];
    for (const key of new Set([hover, selected])) {
      if (!key?.startsWith("w:"))
        continue;
      const w = workers.find((x) => workerKey(x.id) === key);
      const seat = w && seatsByKey.get(w.parentKey);
      const actor = cast.actors.get(key);
      if (!w || !seat || !actor)
        continue;
      out.push({ a: { x: actor.x * 16 + 16, y: actor.y * 16 }, b: { x: seat.x * 16 + 16, y: seat.y * 16 }, alpha: 1, color: parentColor(w.parentKey), solid: true });
    }
    return out;
  }
  function unknownAtEntrance() {
    return fx.envelopes.some((e) => e.from === "outside" || e.to === "outside");
  }
  const refOf = endRef;
  function actorAt(key) {
    const a = cast.actors.get(key);
    if (!a)
      return null;
    const next = a.path[0];
    return next ? { x: a.x + (next.x - a.x) * a.progress, y: a.y + (next.y - a.y) * a.progress } : { x: a.x, y: a.y };
  }
  function pointOf(ref) {
    const [kind, key, ...rest] = ref.split(":");
    const entrance = world?.spots.find((spot) => spot.kind === "entrance") ?? world?.spots.find((spot) => spot.kind === "owner-wait") ?? null;
    if (kind === "intern") {
      const worker = actorAt(workerKey(rest.join(":")));
      if (worker)
        return { x: worker.x * 16 + 16, y: worker.y * 16 };
    }
    if (kind === "bot" || kind === "intern")
      return mailPoint(actorAt(key), seatsByKey.get(key) ?? null, entrance, "bot");
    if (kind === "owner" && world)
      return ownerPoint(world) ?? mailPoint(null, null, entrance, "outside");
    return mailPoint(null, null, entrance, "outside");
  }
  function placed(ref) {
    const [kind, key, ...rest] = ref.split(":");
    if (kind === "intern")
      return !!actorAt(workerKey(rest.join(":")));
    if (kind === "bot")
      return !!actorAt(key) || !!seatsByKey.get(key);
    return kind === "owner" && !!world && !!ownerPoint(world);
  }
  let preparedAt = null;
  function prepareFrame() {
    const now = Date.now();
    preparedAt = now;
    if (advanceMailTo(now))
      scheduler.wake();
  }
  function advanceMailTo(now) {
    return advanceMail(fx, reading, now, { replan: () => retarget(now), read: (key) => life?.interrupt(key, now, READ_MS) });
  }
  function linkViews(now = Date.now()) {
    return fx.visibleLinks(now, placed).map((link) => ({ a: pointOf(link.a), b: pointOf(link.b), alpha: linkAlpha(link, now), color: mailColor(link.type) }));
  }
  function envelopeViews(now = Date.now()) {
    const out = [];
    for (const env of fx.envelopes) {
      const at = envelopeAt(env, pointOf(env.from), pointOf(env.to), now);
      if (at)
        out.push({ ...at, color: mailColor(env.type), badge: envelopeBadge(env) });
    }
    return out;
  }
  function onMail(fresh) {
    mail = fresh;
    const now = Date.now();
    for (const entry of feed.take(fresh.entries)) {
      const from = refOf(entry.from);
      const to = refOf(entry.to);
      if (from === null || to === null)
        continue;
      const fromPt = pointOf(from);
      const toPt = pointOf(to);
      if (fromPt.x === toPt.x && fromPt.y === toPt.y)
        continue;
      fx.addMail(entry, from, to, fromPt, toPt, now, { line: placed(from) && placed(to), reads: to.startsWith("bot:") });
      follow.event(toPt);
      if (entry.from.kind === "bot")
        life?.interrupt(entry.from.key, now, READ_MS);
    }
    retarget();
    updateJournal();
    scheduler.invalidate();
    scheduler.wake();
  }
  async function loadMail() {
    try {
      onMail(await orca.plugin.request("office.mail", undefined, { timeoutMs: 60000 }));
    } catch {}
  }
  function partyName(party) {
    if (party.kind === "outside")
      return "вход (внешний или неизвестный адрес)";
    if (party.kind === "owner")
      return "кабинет CEO (овнер)";
    if (party.kind === "system")
      return "Orca (уведомление)";
    const bot = bots?.find((b) => b.key === party.key);
    const name = bot?.name ?? party.key;
    if (party.kind === "bot")
      return name;
    const intern = extras?.bots[party.key]?.interns?.find((i) => i.id === party.workerId);
    return `${intern?.name ?? "сотрудник"} (сотрудник ${name})`;
  }
  function clock(at) {
    if (at === null)
      return "до открытия";
    const d = new Date(at);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  function updateJournal() {
    journalButton.textContent = mail?.entries.length ? `Журнал · ${mail.entries.length}` : "Журнал";
    env.changed();
    if (!journalOpen)
      return;
    ui.journal = {
      rows: (mail?.entries ?? []).map((e) => ({ id: e.id, time: clock(e.at), from: partyName(e.from), to: partyName(e.to), type: typeName(e.type), color: mailColor(e.type), subject: e.subject })),
      error: mail?.error ?? null
    };
  }
  function mailUnder(point) {
    const now = Date.now();
    const describe = (entryId) => {
      const e = mail?.entries.find((x) => x.id === entryId);
      if (!e)
        return null;
      const unknown = [e.from, e.to].filter((p) => p.kind === "outside").map((p) => p.address);
      return mailTooltip({ from: partyName(e.from), to: partyName(e.to), type: e.type, subject: e.subject, unknown });
    };
    const envs = fx.envelopes.map((env) => ({ id: env.id, at: envelopeAt(env, pointOf(env.from), pointOf(env.to), now) })).filter((e) => e.at);
    const hitEnv = hitPoint(envs.map((e) => e.at), point, 8);
    if (hitEnv >= 0)
      return describe(envs[hitEnv].id);
    const links = fx.visibleLinks(now, placed);
    const hitLink = hitSegment(links.map((l) => ({ a: pointOf(l.a), b: pointOf(l.b) })), point, 4);
    return hitLink >= 0 ? describe(links[hitLink].entryId) : null;
  }
  function toggleLegend() {
    legendOpen = !legendOpen;
    ui.legend = legendOpen ? { types: LEGEND_TYPES.map((t) => ({ color: mailColor(t), name: typeName(t), type: t })) } : null;
    env.changed();
  }
  function toggleJournal() {
    journalOpen = !journalOpen;
    if (!journalOpen)
      ui.journal = null;
    updateJournal();
  }
  function journalClick(id) {
    if (id === "close")
      return toggleJournal();
    const entry = mail?.entries.find((e) => e.id === id);
    const ref = entry && (refOf(entry.from) ?? refOf(entry.to));
    if (!ref || !renderer)
      return;
    const point = pointOf(ref);
    moveCamera(clampCamera({ ...camera, x: point.x, y: point.y, zoom: Math.max(camera.zoom, 3) }, view, renderer.size));
  }
  function toggleFollow() {
    const on = follow.toggle();
    updateFollowButton();
    if (on) {
      const latest = mail?.entries.find((e) => e.at !== null && refOf(e.to) !== null);
      const ref = latest && refOf(latest.to);
      if (ref)
        follow.event(pointOf(ref));
      scheduler.wake();
    }
  }
  function updateFollowButton() {
    followButton.textContent = follow.on ? "Следить: вкл" : "Следить: выкл";
    followButton.style.background = follow.on ? P.working : P.tag;
    followButton.style.color = follow.on ? P.ink : P.tagText;
  }
  function stopFollow() {
    if (follow.interrupt())
      updateFollowButton();
  }
  function openPanel(key) {
    if (selected !== key) {
      selected = key;
      editingLook = null;
      loadChat(key);
    }
    updatePanel();
    scheduler.invalidate();
  }
  function closePanel() {
    if (!selected)
      return;
    selected = null;
    editingLook = null;
    chat = null;
    ui.panel = null;
    updatePanel();
    scheduler.invalidate();
  }
  async function loadChat(key) {
    chat = "loading";
    updatePanel();
    let answer;
    try {
      answer = await orca.plugin.request("office.chat", { key }, { timeoutMs: 20000 });
    } catch {
      answer = { ok: false, reason: "нет данных" };
    }
    if (selected === key) {
      chat = answer;
      updatePanel();
    }
  }
  function updatePanel() {
    env.changed();
    if (decorating && !editingLook) {
      ui.hint.shown = false;
      ui.panel = decorPanelHtml();
      paintDecorPreviews();
      return;
    }
    if (pinning && selected !== (pinning.kind === "bots" ? pinning.who : `w:${pinning.who}`)) {
      pinning = null;
      pinConfirm = null;
    }
    if (pinning) {
      ui.hint.shown = false;
      const name = whoName(pinning.kind, pinning.who);
      if (pinConfirm) {
        const from = seatsOf(pinning.kind).get(pinning.who) ?? null;
        ui.panel = {
          kind: "pinConfirm",
          name,
          place: placeTitle(pinConfirm.desk),
          occupant: whoName(pinning.kind, pinConfirm.occupant),
          occupantPinned: pins[pinning.kind][pinConfirm.occupant] === pinConfirm.desk,
          from: from ? placeTitle(from) : null
        };
      } else
        ui.panel = { kind: "pinPicker", who: pinning.kind, name, choices: pinChoices() };
      return;
    }
    if (selected === "overflow" || selected?.startsWith("w:")) {
      if (editingLook && editingLook === selected) {
        ui.hint.shown = false;
        const worker = workers.find((w) => workerKey(w.id) === selected);
        ui.panel = appearanceView(selected, worker ? shortName(worker.name) : selected.slice(2), looks.get(selected), lookSaved, true);
        paintPreview(selected);
        return;
      }
      ui.hint.shown = false;
      if (selected === "overflow") {
        ui.panel = { kind: "overflow", list: workerOverflow.map((id) => workerView(id)).filter((v) => v !== null) };
        return;
      }
      const view = workerView(selected.slice(2));
      if (view)
        ui.panel = { kind: "worker", worker: view, place: placeView("workers", view.id) };
      else
        closePanel();
      return;
    }
    const bot = selected ? bots?.find((b) => b.key === selected) : undefined;
    if (!bot) {
      ui.panel = null;
      ui.hint.shown = canvas.clientWidth >= 1150;
      if (selected && bots)
        selected = null;
      return;
    }
    ui.hint.shown = false;
    if (editingLook === bot.key) {
      ui.panel = appearanceView(bot.key, bot.name, looks.get(bot.key), lookSaved, false);
      paintPreview(bot.key);
      return;
    }
    ui.panel = { kind: "bot", key: bot.key, model: buildPanel(bot, extras, chat, Date.now()), place: placeView("bots", bot.key) };
  }
  function appearanceView(key, name, look, saved, worker) {
    const list = [...characters.values()];
    const skin = look.character ? list.find((c) => c.id === look.character) : undefined;
    const used = skin ? ownerColorsUsed(skin) : null;
    const shows = (c) => !used || used.has(c);
    const groups = new Map;
    for (const c of list)
      groups.set(c.group, [...groups.get(c.group) ?? [], c]);
    const chip = (field, value, label, selected) => ({ field, value: String(value), label, selected });
    const swatches = (field, colors, value) => colors.map((c, i) => ({ field, value: String(i), color: c, title: c, selected: i === value }));
    const choices = (field, items, value, labels) => items.map((item, i) => {
      const v = typeof value === "number" ? i : item;
      return chip(field, v, labels ? labels(item, i) : item, v === value);
    });
    return {
      kind: "appearance",
      key,
      name,
      worker,
      saved,
      characters: list.length ? {
        human: chip("character", "", "Человек", !skin && !look.character),
        groups: [...groups].map(([group, cs]) => ({ group, list: cs.map((c) => chip("character", c.id, c.name, look.character === c.id)) })),
        missing: Boolean(look.character && !skin)
      } : null,
      coats: skin && skin.coats.length > 1 ? {
        list: skin.coats.map((c, i) => ({ field: "coat", value: c.id, title: c.name, color: Object.values(c.colors)[0] ?? "#888888", selected: look.coat === c.id || i === 0 && !skin.coats.some((x) => x.id === look.coat) })),
        current: (skin.coats.find((c) => c.id === look.coat) ?? skin.coats[0]).name
      } : null,
      hairStyle: skin ? null : choices("hairStyle", HAIR_STYLES, look.hairStyle),
      hair: shows("hair") ? swatches("hair", HAIRS, look.hair) : null,
      skin: shows("skin") ? { label: skin ? "Кожа (руки и лицо)" : "Кожа", list: swatches("skin", SKINS, look.skin) } : null,
      outfit: shows("shirt") ? swatches("outfit", SHIRTS.map(([c]) => c), look.outfit) : null,
      accessory: choices("accessory", [NO_ACCESSORY, ...accessoryList().map((a) => a.id)], look.accessory, (id) => id === NO_ACCESSORY ? "нет" : accessoryList().find((a) => a.id === id)?.name ?? id),
      plate: worker ? null : { max: PLATE_MAX, value: look.plate }
    };
  }
  function workerView(id) {
    const w = workers.find((x) => x.id === id);
    if (!w)
      return null;
    const parent = bots?.find((b) => b.key === w.parentKey);
    const rule = { working: "работает", blocked: "ждёт разрешения", waiting: "ждёт ответа", done: "закончил", idle: "простаивает", unknown: "нет данных" }[w.state];
    const leaves = !w.live ? ` · уйдёт через ${formatDuration(Math.max(0, WORKER_LINGER_MS - (Date.now() - (w.since ?? Date.now()))))}` : "";
    return {
      id: w.id,
      name: w.name,
      parentKey: w.parentKey,
      parentName: parent?.name ?? w.parentKey,
      parentColor: parentColor(w.parentKey),
      agent: w.agent ?? "нет данных",
      state: rule + leaves,
      color: internColor(w.state),
      since: w.since === null ? null : formatDuration(Date.now() - w.since),
      seated: workerSeats.has(w.id),
      trainees: traineesView(w.subagents ?? [], w.subagentsObserved ?? false, Date.now())
    };
  }
  function paintPreview(key) {
    const canvas = env.preview(`look:${key}`, 96, 52);
    const c = canvas?.getContext("2d");
    if (!canvas || !c)
      return;
    c.imageSmoothingEnabled = false;
    c.fillStyle = P.wood;
    c.fillRect(0, 0, canvas.width, canvas.height);
    const look = lookOf(looks.get(key), key, characters);
    const at = (ox, oy) => (x, y, w, h, color) => {
      c.fillStyle = color;
      c.fillRect(ox + x, oy + y, w, h);
    };
    drawCharacter(at(12, 14), look, "walk", "down", 0);
    drawCharacter(at(40, 14), look, "walk", "right", 1);
    drawCharacter(at(68, 14), look, "wait", "up", 0);
  }
  async function saveLook(key, next) {
    lookSaved = await looks.save(key, next);
    scheduler.invalidate();
  }
  function plateInput(value) {
    if (!editingLook)
      return;
    saveLook(editingLook, { ...looks.get(editingLook), plate: cleanPlate(value) });
  }
  async function panelClick(action, data) {
    if (!action || !selected && !decorating)
      return;
    const el = { getAttribute: (name) => data[name.replace(/^data-/, "")] ?? null };
    if (action === "decorClose")
      toggleDecorating();
    else if (action === "animalPick") {
      decorTarget = { kind: "animal", id: el.getAttribute("data-id") ?? "" };
      updatePanel();
    } else if (action === "animalToggle") {
      const id = el.getAttribute("data-id") ?? "";
      const cur = animalChoices[id] ?? {};
      saveAnimals({ ...animalChoices, [id]: cur.off ? { ...cur.coat ? { coat: cur.coat } : {} } : { ...cur, off: true } });
    } else if (action === "animalCoat") {
      const id = el.getAttribute("data-id") ?? "";
      saveAnimals({ ...animalChoices, [id]: { ...animalChoices[id] ?? {}, coat: el.getAttribute("data-coat") ?? "" } });
    } else if (action === "decorPick" || action === "decorReset") {
      const variant = action === "decorPick" ? el.getAttribute("data-variant") : null;
      const part = el.getAttribute("data-part");
      if (decorTarget?.kind === "room" && (part === "floor" || part === "wall"))
        saveDecor(chooseRoom(decor, decorTarget.room, part, variant));
      else if (decorTarget?.kind === "item")
        saveDecor(chooseItems(decor, [itemKey(decorTarget.item)], variant));
    } else if (action === "decorLight" && decorTarget?.kind === "item") {
      const key = itemKey(decorTarget.item);
      saveDecor(switchLight(decor, key, decor.off.includes(key)));
    } else if (action === "decorAll" && decorTarget?.kind === "item") {
      const type = decorTarget.item.type;
      saveDecor(chooseItems(decor, dressable().filter((f) => f.type === type).map(itemKey), decor.items[itemKey(decorTarget.item)] ?? null));
    } else if (!selected)
      return;
    else if (action === "close")
      closePanel();
    else if (action === "pin")
      startPinning(selected.startsWith("w:") ? "workers" : "bots", selected.startsWith("w:") ? selected.slice(2) : selected);
    else if (action === "unpin") {
      const kind = selected.startsWith("w:") ? "workers" : "bots";
      savePins(unpin(pins, kind, kind === "workers" ? selected.slice(2) : selected));
    } else if (action === "pinTo")
      choosePlace(el.getAttribute("data-desk") ?? "");
    else if (action === "pinSwap")
      confirmSwap();
    else if (action === "pinBack") {
      pinConfirm = null;
      updatePanel();
    } else if (action === "pinCancel")
      stopPinning();
    else if (action === "parent" || action === "pick") {
      const key = el.getAttribute("data-key") ?? "";
      openPanel(key);
      const actor = cast.actors.get(key);
      if (actor && renderer)
        moveCamera(clampCamera({ ...camera, x: actor.x * 16 + 8, y: actor.y * 16, zoom: Math.max(camera.zoom, 3) }, view, renderer.size));
    } else if (action === "openWorker") {
      const result = await orca.plugin.request("office.openWorker", { id: el.getAttribute("data-id") ?? "" }).catch(() => ({ opened: false, reason: "нет связи с воркером" }));
      if (!result.opened)
        showNotice(`Не удалось открыть воркспейс: ${result.reason ?? "ошибка"}`);
    } else if (action === "appearance") {
      editingLook = selected;
      updatePanel();
    } else if (action === "back") {
      editingLook = null;
      updatePanel();
    } else if (action === "set" && editingLook) {
      const field = el.getAttribute("data-field");
      const raw = el.getAttribute("data-value") ?? "";
      const value = field === "accessory" || field === "character" || field === "coat" ? raw : Number(raw);
      const coat = field === "character" ? { coat: "" } : {};
      await saveLook(editingLook, { ...looks.get(editingLook), [field]: value, ...coat });
      updatePanel();
    } else if (action === "reset" && editingLook) {
      lookSaved = await looks.reset(editingLook);
      scheduler.invalidate();
      updatePanel();
    } else if (action === "chat")
      loadChat(selected);
    else if (action === "open") {
      const result = await orca.plugin.request("office.openBot", { key: selected }).catch(() => ({ opened: false, reason: "нет связи с воркером" }));
      if (!result.opened)
        showNotice(`Не удалось открыть бота: ${result.reason ?? "ошибка"}`);
    }
  }
  async function loadExtras() {
    try {
      extras = await orca.plugin.request("office.extras", undefined, { timeoutMs: 90000 });
    } catch {}
    afterExtras();
  }
  function afterExtras() {
    apply();
    settled = true;
    updatePanel();
    scheduler.invalidate();
  }
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    view = { width, height };
    ui.hint.shown = !ui.panel && canvas.clientWidth >= 1150;
    env.changed();
    const aimed = globalThis.__pixelOfficeCamera;
    if (renderer && aimed && !userMoved) {
      camera = clampCamera(aimed, view, renderer.size);
      userMoved = true;
    } else if (renderer)
      camera = userMoved ? clampCamera(camera, view, renderer.size) : fitCamera(view, renderer.size);
    zoomLabel.textContent = `${camera.zoom}×`;
    scheduler.invalidate();
  }
  function moveCamera(next) {
    stopFollow();
    if (next.x === camera.x && next.y === camera.y && next.zoom === camera.zoom)
      return;
    camera = next;
    userMoved = true;
    zoomLabel.textContent = `${camera.zoom}×`;
    scheduler.invalidate();
    updateTooltip();
  }
  let zoomAnchor = null;
  function zoomBy(steps, at) {
    stopFollow();
    if (!renderer)
      return;
    const point = at ?? { x: view.width / 2, y: view.height / 2 };
    const now = Date.now();
    if (!zoomAnchor || zoomAnchor.sx !== point.x || zoomAnchor.sy !== point.y || now - zoomAnchor.at > 1500) {
      zoomAnchor = { sx: point.x, sy: point.y, world: screenToWorld(camera, view, point.x, point.y), at: now };
    }
    zoomAnchor.at = now;
    moveCamera(zoomAt(camera, camera.zoom + steps, point.x, point.y, view, renderer.size, zoomAnchor.world));
  }
  function fit() {
    stopFollow();
    if (!renderer)
      return;
    camera = fitCamera(view, renderer.size);
    userMoved = false;
    zoomLabel.textContent = `${camera.zoom}×`;
    scheduler.invalidate();
  }
  function updateHud() {
    const list = bots ?? [];
    const busy = list.filter((bot) => bot.state === "working").length;
    const needs = list.filter((bot) => bot.state === "blocked" || bot.state === "waiting").length;
    const rows = [
      [{ text: world?.name ?? "Pixel Office", bold: true }, { text: ` · ${daylight.look.label} · ${theme.name}`, opacity: 0.7 }],
      [{ text: `\uD83D\uDFE2 ${working(busy)}${needs ? ` · \uD83D\uDFE1 ${needs} ждут овнера` : ""} · ботов: ${list.length}` }]
    ];
    if (list.length === 0 && bots)
      rows.push([{ text: "Ботов не видно" }]);
    ui.pinBanner = null;
    if (decorating)
      ui.pinBanner = "\uD83C\uDFA8 Оформление: кликните по комнате, предмету или человечку · Esc — выйти";
    if (pinning)
      ui.pinBanner = `\uD83D\uDCCC ${whoName(pinning.kind, pinning.who)}: кликните по ${pinning.kind === "bots" ? "кабинету" : "столу"} на карте или выберите в панели · Esc — отмена`;
    if (animalErrors.length)
      rows.push([{ text: `животные: ${animalErrors.length} ошибк. (Shift+D)`, color: P.waiting }]);
    if (themeErrors.length)
      rows.push([{ text: `пакеты скинов: ${themeErrors.length} ошибк. (Shift+D)`, color: P.waiting }]);
    ui.hud = { rows };
    env.changed();
  }
  function updateTooltip() {
    const before = ui.tooltip;
    const showTip = (lines, width) => {
      const r = window.devicePixelRatio || 1;
      ui.tooltip = { lines, x: Math.min(pointer.x / r + 14, window.innerWidth - width - 30), y: pointer.y / r + 14, width };
    };
    const done = () => {
      if (ui.tooltip !== before)
        env.changed();
    };
    if (pointer && hover?.startsWith("w:")) {
      const v = workerView(hover.slice(2));
      if (v) {
        showTip([[{ text: v.name, bold: true }, { text: ` сотрудник ${v.parentName}`, opacity: 0.7 }], [{ text: `● ${v.state}`, color: v.color }], [{ text: "агент: " }, { text: v.agent, agent: v.agent }]], 300);
        return done();
      }
    }
    if (pointer && !hover && mailHover) {
      showTip(mailHover.map((line, i) => i === 0 ? [{ text: line, bold: true }] : [{ text: line, opacity: 0.8 }]), 300);
      return done();
    }
    if (pointer && !hover && renderer) {
      const plate = plateAt(pointer);
      const tip = plate ? `${bots?.find((b) => b.key === plate)?.name ?? plate}: карточка бота` : thingAt(screenToWorld(camera, view, pointer.x, pointer.y)) ? "Ваш стол: что ждёт вас — в Items" : null;
      if (tip) {
        showTip([[{ text: tip }]], 260);
        return done();
      }
    }
    const bot = hover ? bots?.find((b) => b.key === hover) : undefined;
    if (!bot || !pointer) {
      ui.tooltip = null;
      return done();
    }
    const rule = ruleFor(bot.state, signals(bot));
    const since = bot.since === null ? "" : ` · ${formatDuration(Date.now() - bot.since)}`;
    const target = targets.get(bot.key);
    const place = target?.doing ?? (target?.place === "desk" ? placeTitle(target.slot.slice(5)) : target ? placeName(target.place) : "");
    const agent = bot.agents.length ? bot.agents.join(", ") : "—";
    showTip([
      [{ text: bot.name, bold: true }, ...bot.role ? [{ text: ` ${bot.role}`, opacity: 0.7 }] : []],
      [{ text: `● ${rule.label}${since}`, color: STATE_COLOR[bot.state] }],
      [{ text: "агент: " }, { text: agent, agent }],
      ...place ? [[{ text: place, opacity: 0.7 }]] : []
    ], 270);
    done();
  }
  function placeName(place) {
    return { "owner-wait": "в приёмной у двери CEO", sofa: "диван", kitchen: "кухня", standby: "без свободного стола" }[place] ?? place;
  }
  function showNotice(text) {
    ui.notice = text;
    env.changed();
  }
  function hideNotice() {
    if (ui.notice === null)
      return;
    ui.notice = null;
    env.changed();
  }
  function escapeHtml(text) {
    return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  }
  async function toggleDebug() {
    debugOn = !debugOn;
    if (!debugOn) {
      ui.debug = null;
      env.changed();
      return;
    }
    try {
      const info = await orca.plugin.request("office.debug");
      lastEvent = info.lastEvent ? `${info.lastEvent.workspaceId} → ${info.lastEvent.state}` : "нет";
    } catch (error) {
      lastEvent = `debug: ${error.code ?? String(error)}`;
    }
    updateDebug();
  }
  function updateDebug() {
    ui.debug = [
      `кадров ${scheduler.renders} · тиков ${scheduler.ticks} · таймер ${scheduler.running ? "идёт" : "стоит"} · чанков ${renderer?.chunkCount ?? 0} · карта света собрана ${renderer?.lightBuilds ?? 0} раз`,
      `камера ${camera.zoom}× (${Math.round(camera.x)},${Math.round(camera.y)}) · идут ${cast.walking()}`,
      ...(bots ?? []).map((b) => `${b.key}: ${b.state} → ${targets.get(b.key)?.slot ?? "—"}`),
      `последнее событие: ${lastEvent}`,
      `живность: ${ambientWanted() ? "в кадре" : "нет"}${reducedMotion ? " · reduce motion" : ""} · жизнь: ${lifeOn ? "вкл" : "выкл"}, на рутине ${[...targets.values()].filter((t) => t.routine).length}`,
      `места: закреплено ботов ${Object.keys(pins.bots).length}, сотрудников ${Object.keys(pins.workers).length}; запомнено ${Object.keys(botMemory).length}${storageNote ? " · " + storageNote : ""}`,
      ...themeErrors,
      ...animalErrors
    ].join(`
`);
    env.changed();
  }
  const zoomSteps = new ZoomAccumulator;
  function devicePoint(event) {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    return { x: (event.clientX - rect.left) * dpr, y: (event.clientY - rect.top) * dpr };
  }
  let drag = null;
  let pressAt = null;
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    stopFollow();
    if (!renderer)
      return;
    const dpr = window.devicePixelRatio || 1;
    if (event.ctrlKey || event.metaKey) {
      const unit = event.deltaMode === 1 ? 40 : 1;
      const steps = zoomSteps.push(event.deltaY * unit * (event.ctrlKey && !event.metaKey ? 4 : 1));
      if (steps)
        zoomBy(steps, devicePoint(event));
      return;
    }
    const unit = event.deltaMode === 1 ? 16 : 1;
    moveCamera(panBy(camera, -event.deltaX * unit * dpr, -event.deltaY * unit * dpr, view, renderer.size));
  }, { passive: false });
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 && event.button !== 1)
      return;
    stopFollow();
    drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
    pressAt = { x: event.clientX, y: event.clientY };
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {}
    canvas.style.cursor = "grabbing";
  });
  canvas.addEventListener("pointermove", (event) => {
    const dpr = window.devicePixelRatio || 1;
    pointer = devicePoint(event);
    if (drag && renderer) {
      const dx = (event.clientX - drag.x) * dpr;
      const dy = (event.clientY - drag.y) * dpr;
      drag.x = event.clientX;
      drag.y = event.clientY;
      moveCamera(panBy(camera, dx, dy, view, renderer.size));
      return;
    }
    if (!renderer)
      return;
    const point = screenToWorld(camera, view, pointer.x, pointer.y);
    const next = renderer.hit(cast.views(), point.x, point.y);
    mailHover = next ? null : mailUnder(point);
    if (next !== hover) {
      hover = next;
      canvas.style.cursor = hover ? "pointer" : "grab";
      scheduler.invalidate();
    }
    if (!hover)
      canvas.style.cursor = plateAt(pointer) || thingAt(point) ? "pointer" : "grab";
    updateTooltip();
  });
  const endDrag = (event) => {
    if (!drag || drag.id !== event.pointerId)
      return;
    drag = null;
    canvas.style.cursor = hover ? "pointer" : "grab";
    const start = pressAt;
    pressAt = null;
    if (event.type !== "pointerup" || !start || !renderer)
      return;
    if (Math.abs(event.clientX - start.x) + Math.abs(event.clientY - start.y) > 5)
      return;
    const point = devicePoint(event);
    const world = screenToWorld(camera, view, point.x, point.y);
    if (decorating) {
      const pet = zoo ? renderer.hitAnimal(zoo.views(Date.now(), 0), world.x, world.y) : null;
      const who = pet ? null : renderer.hit(cast.views(), world.x, world.y);
      if (pet) {
        editingLook = null;
        decorTarget = { kind: "animal", id: pet };
      } else if (who) {
        selected = who;
        editingLook = who;
      } else {
        editingLook = null;
        decorTarget = decorAt(world);
      }
      updatePanel();
      scheduler.invalidate();
      return;
    }
    if (pinning) {
      const desk = pickAt(world);
      if (desk)
        choosePlace(desk);
      return;
    }
    const key = renderer.hit(cast.views(), world.x, world.y);
    if (key)
      openPanel(key);
    else
      closePanel();
    if (key)
      env.clicked(key);
    else {
      const plate = plateAt(point);
      if (plate)
        env.clickedPlate(plate);
      else {
        const thing = thingAt(world);
        if (thing)
          env.clickedThing(thing);
      }
    }
  };
  function plateAt(point) {
    const dpr = window.devicePixelRatio || 1;
    const z = camera.zoom;
    if (!bots || z / dpr < 1.5)
      return null;
    const o = origin(camera, view);
    const fontPx = Math.round(Math.min(10, 3 * z / dpr + 2) * dpr);
    ctx.font = `bold ${fontPx}px ui-monospace, "SF Mono", Menlo, monospace`;
    const h = fontPx + 4 * dpr;
    for (const bot of bots) {
      const seat = seatsByKey.get(bot.key);
      if (!seat)
        continue;
      const n = workers.filter((w) => w.parentKey === bot.key && w.live).length;
      const plates = [];
      const text = looks.get(bot.key).plate;
      if (text) {
        const w = ctx.measureText(text).width + 6 * dpr;
        plates.push([text, o.x + (seat.x * 16 + 7) * z - w, w]);
      }
      if (n)
        plates.push([employees(n), o.x + (seat.x * 16 + 27) * z, ctx.measureText(employees(n)).width + 6 * dpr]);
      const cy = o.y + (seat.y * 16 - 5) * z;
      for (const [, left, w] of plates) {
        if (point.x >= left && point.x < left + w && Math.abs(point.y - cy) <= h / 2)
          return bot.key;
      }
    }
    return null;
  }
  function thingAt(point) {
    if (!world)
      return null;
    for (const item of world.furniture) {
      if (item.type !== "ceo-desk")
        continue;
      if (point.x >= item.x * 16 && point.x < (item.x + item.w) * 16 && point.y >= item.y * 16 - 12 && point.y < (item.y + item.h) * 16)
        return item.type;
    }
    return null;
  }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("pointerleave", () => {
    pointer = null;
    if (hover) {
      hover = null;
      scheduler.invalidate();
    }
    updateTooltip();
  });
  window.addEventListener("keydown", (event) => {
    if (!event.metaKey && !event.ctrlKey && !event.altKey)
      stopFollow();
    if (event.key === "Escape" && decorating) {
      if (editingLook) {
        editingLook = null;
        updatePanel();
      } else
        toggleDecorating();
      return;
    }
    if (event.key === "Escape" && pinning) {
      stopPinning();
      updateHud();
      return;
    }
    if (event.key === "Escape" && selected) {
      closePanel();
      return;
    }
    if (event.shiftKey && (event.key === "D" || event.key === "d")) {
      toggleDebug();
      return;
    }
    if (!renderer)
      return;
    const step = 48 * camera.zoom;
    const pans = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (event.key in pans) {
      const [dx, dy] = pans[event.key];
      moveCamera(panBy(camera, dx, dy, view, renderer.size));
    } else if (event.key === "+" || event.key === "=")
      zoomBy(1);
    else if (event.key === "-" || event.key === "_")
      zoomBy(-1);
    else if (event.key === "f" || event.key === "F" || event.key === "0")
      fit();
    else
      return;
    event.preventDefault();
  });
  new ResizeObserver(resize).observe(canvas);
  orca.plugin.on("office.desks", show);
  orca.plugin.on("office.extras", (fresh) => {
    extras = fresh;
    afterExtras();
  });
  orca.plugin.on("office.mail", onMail);
  resize();
  updateHud();
  const starting = (async () => {
    orca.document?.get();
    try {
      await loadOffice();
    } catch (error) {
      showNotice(error.message);
    }
    try {
      show(await orca.plugin.request("office.desks"));
    } catch (error) {
      const code = error.code ?? "error";
      showNotice(`Нет связи с воркером плагина (${code})`);
    }
    loadExtras();
    loadMail();
    let dataTicks = 0;
    setInterval(() => {
      dataTicks += 1;
      if (daylight.check())
        applyLook();
      loadMail();
      if (dataTicks % 2 === 0)
        loadExtras();
      scheduler.invalidate();
    }, 15000);
  })();
  return {
    ui,
    starting,
    palette: P,
    zoomBy,
    fit,
    toggleJournal,
    toggleLegend,
    journalClick,
    panelClick,
    plateInput,
    openLook(key) {
      openPanel(key);
      editingLook = key;
      updatePanel();
    },
    keys: () => cast.views().map((v) => v.key),
    invalidate: () => scheduler.invalidate()
  };
}
export {
  FADE_STEPS,
  NO_AGENT,
  iconFor,
  shadeOf,
  startOffice
};
