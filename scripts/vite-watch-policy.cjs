'use strict';

// Git ignores generated output, but Vite's file watcher does not.
// Windows holds Cargo executables and WebView2 Cookies databases locked;
// watching them aborts Node with EBUSY. Keep all source HMR active.
const generatedOutput=/(?:^|[\\/])(?:src-tauri[\\/]target|native-core[\\/]target|reports[\\/]local)(?:[\\/]|$)/;
module.exports=function shouldIgnoreViteWatchPath(filePath){
 return typeof filePath==='string'&&generatedOutput.test(filePath);
};
