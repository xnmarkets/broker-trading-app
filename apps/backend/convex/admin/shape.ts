import { v, type Validator } from "convex/values";

/** Return validator for a `.paginate()` result whose page items match `item`. */
export const pageV = <T extends Validator<any, "required", any>>(item: T) =>
  v.object({
    page: v.array(item),
    isDone: v.boolean(),
    continueCursor: v.string(),
    splitCursor: v.optional(v.union(v.string(), v.null())),
    pageStatus: v.optional(v.union(v.literal("SplitRecommended"), v.literal("SplitRequired"), v.null())),
  });
