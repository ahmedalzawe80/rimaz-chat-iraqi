'use strict';

function createTransactionQueue() {
  let tail = Promise.resolve();

  function run(work) {
    if (typeof work !== 'function') {
      throw new TypeError('transaction work must be a function');
    }

    const operation = tail.then(work);
    tail = operation.catch(() => {});
    return operation;
  }

  function drain() {
    return tail;
  }

  return { run, drain };
}

module.exports = { createTransactionQueue };
