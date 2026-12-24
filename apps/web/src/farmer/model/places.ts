/** Where the racks stand on the farm, in metres from the middle of the house: three rows of six. */
const COLUMN = [-7.75, -4.65, -1.55, 1.55, 4.65, 7.75], ROW = [-4.5, 0, 4.5];
export const RACK_AT: ReadonlyMap<string, { x: number; z: number }> = new Map(ROW.flatMap((z, r) => COLUMN.map((x, c) => [`bed-${String(r * 6 + c + 1).padStart(2, "0")}`, { x, z }])) as [string, { x: number; z: number }][]);
/** The house, and the plant room built against its end. Everything in them stands on `FLOOR_Y`. */
export const HOUSE = { x0: -9.75, x1: 9.75, z0: -7.1, z1: 7.1, eaves: 3.3, ridge: 5 };
export const ROOM = { x0: 11.1, x1: 14.5 };
export const FLOOR_Y = 0;
/** Machines are drawn this much larger than life, so what they do can be read from the yard. */
export const LARGER = 1.35;
/** How high up the end wall a fan's own foot is, and where the heaters stand: their ducts run through both walls into the house. */
export const FAN_UP = 0.75, HEATER_X = 12.42;
