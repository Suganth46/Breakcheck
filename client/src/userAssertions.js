// Fixed synthetic inputs shared with the offline Users replay.
export const original = { id: 42, name: "Alex" };
export const replacement = { userId: 42, name: "Alex" };
export const transition = { ...original, ...replacement };

export const mobile = user => user.id === 42;
export const mobile2 = user => user.userId === 42;
export const admin = user => user.name === "Alex";
export const fallback = user => (user.userId ?? user.id) === 42;
