// Lightweight in-memory MongoDB shim with JSON file persistence.
// Provides mongoose-compatible API used by this project:
//   mongoose.connect(url), mongoose.model(name, schema) -> Model
//   Model: find, findOne, findById, findByIdAndUpdate, findByIdAndDelete,
//          deleteMany, save() (on document instances)
//
// Supports Schema fields with `type`, `required`, `unique`, plus arbitrary
// other fields. Timestamps are added if `timestamps: true` in schema options.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '.data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);

function newId() {
  return crypto.randomBytes(12).toString('hex');
}

function nowISO() {
  return new Date().toISOString();
}

class Collection {
  constructor(name) {
    this.name = name;
    this.file = path.join(DATA_DIR, name + '.json');
    if (!fs.existsSync(this.file)) fs.writeFileSync(this.file, '[]');
  }
  read() {
    try { return JSON.parse(fs.readFileSync(this.file, 'utf8') || '[]'); }
    catch { return []; }
  }
  write(rows) {
    fs.writeFileSync(this.file, JSON.stringify(rows, null, 2));
  }
  // query: plain object with optional $regex/$options, or null
  match(row, query) {
    if (!query || (typeof query === 'object' && Object.keys(query).length === 0)) return true;
    for (const key of Object.keys(query)) {
      const cond = query[key];
      const val = row[key];
      if (cond && typeof cond === 'object' && '$regex' in cond) {
        const re = new RegExp(cond.$regex || '', cond.$options || '');
        if (typeof val !== 'string' || !re.test(val)) return false;
      } else if (val !== cond) {
        return false;
      }
    }
    return true;
  }
  applySet(row, update) {
    if (!update) return;
    if (update.$set) Object.assign(row, update.$set);
    else if (Object.keys(update).every(k => k.startsWith('$'))) {
      // other operators ignored for this project
    } else {
      Object.assign(row, update);
    }
  }
}

class Query {
  constructor(rows, collection) {
    this.rows = rows;
    this.collection = collection;
  }
  then(resolve, reject) {
    Promise.resolve(this.rows).then(resolve, reject);
  }
  catch(reject) { return this.then(undefined, reject); }
}

class Model {
  constructor(doc, collection, schema) {
    Object.assign(this, doc);
    this._collection = collection;
    this._schema = schema;
    // mongoose-style accessor so code that does user._doc still works
    this._doc = { ...doc };
  }
  toJSON() {
    // strip internal fields and return plain data (mongoose-style)
    const out = { ...this };
    delete out._collection;
    delete out._schema;
    delete out._doc;
    return out;
  }
  async save() {
    const rows = this._collection.read();
    // uniqueness checks
    if (this._schema && this._schema._uniques) {
      for (const [field, msg] of this._schema._uniques) {
        if (this[field] != null && rows.some(r => r[field] === this[field] && r._id !== this._id)) {
          const err = new Error(msg || 'Duplicate key');
          err.code = 11000;
          throw err;
        }
      }
    }
    if (!this._id) {
      this._id = newId();
      this.createdAt = nowISO();
      this.updatedAt = nowISO();
      const row = { ...this };
      delete row._collection;
      delete row._schema;
      rows.push(row);
      this._collection.write(rows);
      return this;
    }
    this.updatedAt = nowISO();
    const idx = rows.findIndex(r => r._id === this._id);
    const row = idx >= 0 ? rows[idx] : (rows.push({}), rows[rows.length - 1]);
    Object.assign(row, this);
    delete row._collection;
    delete row._schema;
    row._id = this._id;
    if (idx < 0) rows.push(row); else rows[idx] = row;
    this._collection.write(rows);
    return this;
  }
}

function buildModel(name, schema) {
  const collection = new Collection(name);
  function wrap(rows) {
    return rows.map(r => new Model({ ...r }, collection, schema));
  }
  const ModelCtor = function (doc) {
    return new Model(doc || {}, collection, schema);
  };
  ModelCtor.modelName = name;
  ModelCtor.find = (query) => {
    const rows = wrap(collection.read().filter(r => collection.match(r, query)));
    return new Query(rows, collection);
  };
  ModelCtor.findOne = async (query) => {
    const row = collection.read().find(r => collection.match(r, query));
    return row ? new Model({ ...row }, collection, schema) : null;
  };
  ModelCtor.findById = async (id) => {
    const row = collection.read().find(r => r._id === id);
    return row ? new Model({ ...row }, collection, schema) : null;
  };
  ModelCtor.findByIdAndUpdate = async (id, update, opts) => {
    const rows = collection.read();
    const idx = rows.findIndex(r => r._id === id);
    if (idx < 0) return null;
    collection.applySet(rows[idx], update);
    rows[idx].updatedAt = nowISO();
    collection.write(rows);
    return opts && opts.new ? new Model({ ...rows[idx] }, collection, schema) : new Model({ ...rows[idx] }, collection, schema);
  };
  ModelCtor.findByIdAndDelete = async (id) => {
    const rows = collection.read();
    const idx = rows.findIndex(r => r._id === id);
    if (idx < 0) return null;
    const [removed] = rows.splice(idx, 1);
    collection.write(rows);
    return removed;
  };
  ModelCtor.deleteMany = async (query) => {
    const rows = collection.read();
    const kept = rows.filter(r => !collection.match(r, query));
    const removed = rows.length - kept.length;
    collection.write(kept);
    return { deletedCount: removed };
  };
  return ModelCtor;
}

// monkey-patch mongoose
const mongoose = require('mongoose');

function patchMongoose() {
  mongoose.connection.readyState = 1; // pretend connected
  mongoose.Schema = function (def, opts) {
    const schema = { def, opts: opts || {}, _uniques: [] };
    for (const [key, val] of Object.entries(def)) {
      if (val && val.unique) {
        schema._uniques.push([key, `E11000 duplicate key error collection: ${key}`]);
      }
    }
    return schema;
  };
  mongoose.Schema.Types = { ObjectId: String };
  const _origModel = mongoose.model.bind(mongoose);
  mongoose.model = function (name, schema) {
    if (mongoose.models && mongoose.models[name]) return mongoose.models[name];
    const M = buildModel(name, schema);
    mongoose.models[name] = M;
    return M;
  };
  mongoose.models = mongoose.models || {};
}

patchMongoose();

module.exports = mongoose;