// Builds a URL slug from a title with a random numeric prefix.
export const generateSlug = (title) => {
  const generatedSlug =
    Math.floor(Math.random() * 100) +
    1 +
    "-" +
    title
      .toLowerCase()
      .replace(/ /g, "-")
      .replace(/[^\w-]+/g, "");
  return generatedSlug;
};
