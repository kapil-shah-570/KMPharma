// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"

const FileSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, ref: "Organization", index: true },
  uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  portal: { type: String, enum: ["seller", "buyer", "admin", "system"], required: true },
  purpose: { type: String, required: true },
  visibility: { type: String, enum: ["public", "private"], required: true },
  key: { type: String, required: true, private: true },
  name: { type: String, required: true },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true },
  sha256: { type: String, private: true },
  /** Orgs (besides the owner) allowed to read, e.g. a buyer's return evidence shared with the seller. */
  sharedWithOrgIds: [{ type: Schema.Types.ObjectId }],
}, { timestamps: true })
export const FileObject = mongoose.model("File", FileSchema)
