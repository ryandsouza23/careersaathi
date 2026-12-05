import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const institutionSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    /** Numeric-looking code kept as a string, e.g. "123". */
    institutionCode: { type: String, required: true, unique: true, trim: true },
    address: { type: String, trim: true },
    contactEmail: { type: String, trim: true, lowercase: true },
    settings: {
      /** Whether instructors may read student questionnaires. */
      instructorsCanViewInterests: { type: Boolean, default: true },
    },
  },
  { timestamps: true },
);

export type Institution = InferSchemaType<typeof institutionSchema>;
export type InstitutionDoc = HydratedDocument<Institution>;
export const InstitutionModel = model('Institution', institutionSchema);
