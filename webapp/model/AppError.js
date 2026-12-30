sap.ui.define([], () => {
  'use strict';

  // An error that is safe and useful to show to the user.
  class AppError extends Error {
    constructor(code, title, detail = '', hint = '', status = 502) {
      super(title);
      Object.assign(this, { code, title, detail, hint, status });
    }
    toJSON() {
      return { code: this.code, title: this.title, detail: this.detail, hint: this.hint };
    }
  }

  return AppError;
});
