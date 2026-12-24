type Boxed<T> = { parentElement: T | null };

/**
 * Whether a part stands in a window over the page (search, more screens). A
 * line that comes into the page under the bar does not push such a window, so
 * nothing in it is scrolled on to make up for it.
 */
export const overPage = <T extends Boxed<T>>(part: T | null, positionOf: (part: T) => string): boolean => !!part && (positionOf(part) === "fixed" || overPage(part.parentElement, positionOf));
