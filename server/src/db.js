import { MongoClient, ObjectId } from 'mongodb';

export class DuplicateError extends Error {
  constructor() {
    super('這一站已經有同名店家');
    this.status = 409;
  }
}

const toDto = ({ _id, station, name, category, note, createdAt }) => ({
  id: String(_id), station, name, category, note, createdAt,
});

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
    async counts() {
      const rows = await stores.aggregate([{ $group: { _id: '$station', n: { $sum: 1 } } }]).toArray();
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
    async remove(id) {
      if (!ObjectId.isValid(id)) return false;
      const { deletedCount } = await stores.deleteOne({ _id: new ObjectId(id) });
      return deletedCount === 1;
    },
    async ping() {
      await db.command({ ping: 1 });
    },
  };
}
