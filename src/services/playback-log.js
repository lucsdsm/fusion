const events = [];

function record(message) {
    events.push({time: new Date().toISOString(), message});
    if (events.length > 50) events.shift();
}

function recent() { return events.slice().reverse(); }

module.exports = {record, recent};
