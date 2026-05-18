/** Strip sensitive fields before sending User documents in API responses. */
export const sanitizeUser = (user) => {
  if (!user) return null;
  const doc = user.toObject ? user.toObject() : { ...user };
  delete doc.password;
  delete doc.__v;
  return doc;
};
