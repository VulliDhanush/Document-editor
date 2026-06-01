import mongoose from 'mongoose';

const versionSchema = mongoose.Schema(
  {
    document: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
    },
    title: {
      type: String,
      required: true,
      default: 'Version Snapshot',
    },
    content: {
      type: String,
      required: true,
      default: '',
    },
    yDocState: {
      type: Buffer, // Binary Yjs update representing the CRDT state at this point in time
      required: true,
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true, // will automatically add createdAt representing snapshot time
  }
);

const Version = mongoose.model('Version', versionSchema);

export default Version;
