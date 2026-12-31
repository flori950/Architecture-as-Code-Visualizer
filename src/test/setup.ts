import '@testing-library/jest-dom';

// jsdom has no layout, so there is nothing to scroll to.
Element.prototype.scrollIntoView = () => {};
