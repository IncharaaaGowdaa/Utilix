import mongoose from "mongoose";

const { Schema } = mongoose;
const Mixed = Schema.Types.Mixed;

const assetSchema = new Schema(
  {
    provider: { type: String, required: true, trim: true },
    resourceType: { type: String, required: true, trim: true },
    metadata: { type: Mixed, default: {} },
    availability: { type: Mixed, default: {} },
    pricing: { type: Mixed, default: {} },
    sellerInfo: { type: Mixed, default: {} },
    lifecycle: { type: Mixed, default: {} },
    status: {
      type: String,
      enum: ["pending", "listed", "reserved", "sold"],
      default: "pending"
    }
  },
  { timestamps: true }
);

assetSchema.index({ provider: 1 });
assetSchema.index({ resourceType: 1 });
assetSchema.index({ status: 1 });

assetSchema.set("toJSON", {
  versionKey: false,
  transform(doc, ret) {
    ret.id = ret._id;
    delete ret._id;
  }
});

const Asset = mongoose.models.Asset || mongoose.model("Asset", assetSchema);
export default Asset;
