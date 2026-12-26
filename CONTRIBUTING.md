# Contributing

    npm install
    npm test

The browser tests need Google Chrome. The database tests are skipped unless you set `TEST_MONGO` and `TEST_POSTGRES` to local test databases. **They delete data in those databases.**

    TEST_MONGO=mongodb://localhost:27017 TEST_POSTGRES=postgres://postgres:postgres@localhost:5432/postgres npm test

A false "OK" is the worst bug this project can have. If you find an app that saves duplicates and clicktwice calls it safe, please open an issue with a small page that shows it.
