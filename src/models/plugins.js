/** Expose `id` instead of `_id` and hide `__v` in API responses. */
export function toJSONPlugin(schema) {
  schema.set('toJSON', {
    virtuals: true,
    transform: (_doc, ret) => {
      ret.id = ret._id?.toString();
      delete ret._id;
      delete ret.__v;
      return ret;
    },
  });
}
