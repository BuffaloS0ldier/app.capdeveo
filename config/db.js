/**
 * Wrapper PostgreSQL qui imite l'API Supabase
 * Permet de migrer facilement de Supabase vers PostgreSQL local
 */

const pool = require('./postgres');

class PostgresWrapper {
    /**
     * Méthode from() - Initialise une requête sur une table
     */
    from(table) {
        return new QueryBuilder(table, pool);
    }

    /**
     * Méthode rpc() - Appelle une fonction SQL
     */
    async rpc(functionName, params) {
        try {
            const paramKeys = Object.keys(params);
            const paramValues = Object.values(params);
            const paramPlaceholders = paramKeys.map((_, i) => `$${i + 1}`).join(', ');

            const query = `SELECT ${functionName}(${paramPlaceholders})`;
            const result = await pool.query(query, paramValues);

            return { data: result.rows[0][functionName], error: null };
        } catch (error) {
            return { data: null, error };
        }
    }
}

class QueryBuilder {
    constructor(table, pool) {
        this.table = table;
        this.pool = pool;
        this.selectColumns = '*';
        this.whereConditions = [];
        this.whereValues = [];
        this.orderByClause = '';
        this.limitValue = null;
        this.singleRow = false;
        this.countRows = false;
        this.updateData = null;
        this.insertData = null;
        this.isDelete = false;
    }

    /**
     * SELECT - Sélectionner des colonnes
     */
    select(columns = '*', options = {}) {
        // Ne rien faire si appelé après insert/update/delete (compatibilité Supabase)
        if (!this.insertData && !this.updateData && !this.isDelete) {
            this.selectColumns = columns;
            if (options.count === 'exact') {
                this.countRows = true;
            }
            if (options.head === true) {
                this.headOnly = true;
            }
        }
        return this;
    }

    /**
     * WHERE eq - Égalité
     */
    eq(column, value) {
        this.whereConditions.push(`${column} = $${this.whereValues.length + 1}`);
        this.whereValues.push(value);
        return this;
    }

    /**
     * WHERE ilike - Recherche insensible à la casse
     */
    ilike(column, pattern) {
        this.whereConditions.push(`${column} ILIKE $${this.whereValues.length + 1}`);
        this.whereValues.push(pattern);
        return this;
    }

    /**
     * WHERE in - Dans une liste
     */
    in(column, values) {
        const placeholders = values.map((_, i) => `$${this.whereValues.length + i + 1}`).join(', ');
        this.whereConditions.push(`${column} IN (${placeholders})`);
        this.whereValues.push(...values);
        return this;
    }

    /**
     * WHERE gte - Supérieur ou égal
     */
    gte(column, value) {
        this.whereConditions.push(`${column} >= $${this.whereValues.length + 1}`);
        this.whereValues.push(value);
        return this;
    }

    /**
     * WHERE lte - Inférieur ou égal
     */
    lte(column, value) {
        this.whereConditions.push(`${column} <= $${this.whereValues.length + 1}`);
        this.whereValues.push(value);
        return this;
    }

    /**
     * ORDER BY
     */
    order(column, options = {}) {
        const direction = options.ascending === false ? 'DESC' : 'ASC';
        this.orderByClause = `ORDER BY ${column} ${direction}`;
        return this;
    }

    /**
     * LIMIT
     */
    limit(count) {
        this.limitValue = count;
        return this;
    }

    /**
     * SINGLE - Retourne une seule ligne
     */
    single() {
        // Ne définir singleRow que si ce n'est pas un insert/update (ils retournent déjà une seule ligne)
        if (!this.insertData && !this.updateData) {
            this.singleRow = true;
            this.limitValue = 1;
        }
        return this;
    }

    /**
     * Exécuter la requête
     */
    async execute() {
        try {
            // UPDATE
            if (this.updateData) {
                const columns = Object.keys(this.updateData);
                const values = Object.values(this.updateData);
                const setClause = columns.map((col, i) => `${col} = $${i + 1}`).join(', ');

                let query = `UPDATE ${this.table} SET ${setClause}`;
                const allValues = [...values, ...this.whereValues];

                if (this.whereConditions.length > 0) {
                    const adjustedWhere = this.whereConditions.map(condition => {
                        return condition.replace(/\$(\d+)/g, (_, num) => `$${parseInt(num) + values.length}`);
                    });
                    query += ` WHERE ${adjustedWhere.join(' AND ')}`;
                }

                query += ' RETURNING *';
                const result = await this.pool.query(query, allValues);
                return { data: result.rows[0], error: null };
            }

            // INSERT
            if (this.insertData) {
                const columns = Object.keys(this.insertData);
                const values = Object.values(this.insertData);
                const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');

                const query = `
                    INSERT INTO ${this.table} (${columns.join(', ')})
                    VALUES (${placeholders})
                    RETURNING *
                `;
                const result = await this.pool.query(query, values);
                return { data: result.rows[0], error: null };
            }

            // DELETE
            if (this.isDelete) {
                let query = `DELETE FROM ${this.table}`;
                if (this.whereConditions.length > 0) {
                    query += ` WHERE ${this.whereConditions.join(' AND ')}`;
                }
                await this.pool.query(query, this.whereValues);
                return { error: null };
            }

            // SELECT
            let query = `SELECT ${this.selectColumns} FROM ${this.table}`;

            if (this.whereConditions.length > 0) {
                query += ` WHERE ${this.whereConditions.join(' AND ')}`;
            }

            if (this.orderByClause) {
                query += ` ${this.orderByClause}`;
            }

            if (this.limitValue) {
                query += ` LIMIT ${this.limitValue}`;
            }

            // Si c'est juste pour compter (head: true)
            if (this.headOnly) {
                const countQuery = query.replace(`SELECT ${this.selectColumns}`, 'SELECT COUNT(*)');
                const result = await this.pool.query(countQuery, this.whereValues);
                return { data: null, error: null, count: parseInt(result.rows[0].count) };
            }

            // Exécuter la requête
            const result = await this.pool.query(query, this.whereValues);

            // Si on veut aussi le count
            let count = null;
            if (this.countRows) {
                const countQuery = query.replace(`SELECT ${this.selectColumns}`, 'SELECT COUNT(*)');
                const countResult = await this.pool.query(countQuery, this.whereValues);
                count = parseInt(countResult.rows[0].count);
            }

            // Si single(), retourner une seule ligne
            if (this.singleRow) {
                if (result.rows.length === 0) {
                    return { data: null, error: { message: 'No rows found' } };
                }
                return { data: result.rows[0], error: null, count };
            }

            return { data: result.rows, error: null, count };
        } catch (error) {
            return { data: null, error, count: null };
        }
    }

    // Alias pour execute() (compatibilité Supabase)
    then(resolve, reject) {
        return this.execute().then(resolve, reject);
    }

    /**
     * INSERT
     */
    insert(data) {
        // Si c'est un tableau, prendre le premier élément (compatibilité Supabase)
        this.insertData = Array.isArray(data) ? data[0] : data;
        return this;
    }

    /**
     * UPDATE
     */
    update(data) {
        this.updateData = data;
        return this;
    }

    /**
     * DELETE
     */
    delete() {
        this.isDelete = true;
        return this;
    }
}

// Créer et exporter une instance
const db = new PostgresWrapper();
module.exports = db;
