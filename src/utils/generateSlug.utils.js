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
