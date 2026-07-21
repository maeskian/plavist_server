// Wraps a single value in an array when it is not already one.
export const normalizeToArray = (data) => {
  if (!data) return [];
  return Array.isArray(data) ? data : [data];
};
