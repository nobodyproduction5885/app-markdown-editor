'use strict';

// /json/version is discovery evidence, not permission to connect to an
// arbitrary URL. Only accept the browser-scoped WebSocket on the exact
// ephemeral IPv4 loopback port assigned to this one test process.
function browserCdpSocket(version, expectedPort) {
 if(!Number.isInteger(expectedPort)||expectedPort<1||expectedPort>65535)return null;
 const raw=version&&typeof version==='object'?version.webSocketDebuggerUrl:null;
 if(typeof raw!=='string')return null;
 const match=/^ws:\/\/(localhost|127\.0\.0\.1):([0-9]{1,5})(\/devtools\/browser\/[a-z0-9._-]+)$/i.exec(raw);
 if(!match||Number(match[2])!==expectedPort)return null;
 // Avoid localhost/IPv6 resolution differences on a Windows IPv4 listener.
 return 'ws://127.0.0.1:'+expectedPort+match[3];
}
module.exports={browserCdpSocket};
