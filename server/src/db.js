import { MongoClient, ObjectId } from 'mongodb';
import { withDefaults } from '../../public/js/schema.js';

export class DuplicateError extends Error {
  constructor() {
    super('這一站已經有同名店家');
    this.status = 409;
  }
}

const toDto = ({ _id, nameKey, ...rest }) => withDefaults({ id: String(_id), ...rest });
const oid = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);

// 整個程式只建立一次連線，所有請求共用。
export async function connectMongo(url, dbName) {
  const client = new MongoClient(url, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  const db = client.db(dbName);
  const stores = db.collection('stores');
  await stores.createIndex({ station: 1, nameKey: 1 }, { unique: true });

  return {
    client,
    async list(station) {
      const rows = await stores.find({ station }).sort({ createdAt: -1 }).toArray();
      return rows.map(toDto);
    },
    async counts(category) {
      const match = category ? [{ $match: { category } }] : [];
      const rows = await stores.aggregate([...match, { $group: { _id: '$station', n: { $sum: 1 } } }]).toArray();
      return Object.fromEntries(rows.map((r) => [r._id, r.n]));
    },
    async create(store) {
      const doc = { ...store, createdAt: new Date() };
      try {
        const { insertedId } = await stores.insertOne(doc);
        return toDto({ ...doc, _id: insertedId });
      } catch (err) {
        if (err.code === 11000) throw new DuplicateError();
        throw err;
      }
    },
    async get(id) {
      const _id = oid(id);
      const row = _id && (await stores.findOne({ _id }));
      return row ? toDto(row) : null;
    },
    async update(id, store) {
      const _id = oid(id);
      if (!_id) return null;
      try {
        const row = await stores.findOneAndUpdate(
          { _id },
          { $set: { ...store, updatedAt: new Date() } },
          { returnDocument: 'after' },
        );
        return row ? toDto(row) : null;
      } catch (err) {
        if (err.code === 11000) throw new DuplicateError();
        throw err;
      }
    },
    async remove(id) {
      const _id = oid(id);
      if (!_id) return false;
      const { deletedCount } = await stores.deleteOne({ _id });
      return deletedCount === 1;
    },
    async ping() {
      await db.command({ ping: 1 });
    },
  };
}
