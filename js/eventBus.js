// eventBus.js I can get EVENT DRIVEN ARCHITECTURE
// they "emit" an event and anyone interested "listens".

const listeners = {};   // event name thatlist of functions to call

export const bus = {
  on(name, fn) { (listeners[name] ||= []).push(fn); },
  off(name, fn) { listeners[name] = (listeners[name] || []).filter(f => f !== fn); },
  emit(name, data) { (listeners[name] || []).forEach(fn => fn(data)); }
};

