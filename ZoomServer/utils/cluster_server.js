// cluster_server.js
const cluster = require('cluster');
const os = require('os');

if (cluster.isMaster) {
  const numCPUs = os.cpus().length;
  console.log(`[MASTER] CPU 코어 ${numCPUs} 감지, 워커 생성`);
  for (let i = 0; i < numCPUs; i++) {
    cluster.fork();
  }
  cluster.on('exit', (worker) => {
    console.log(`[MASTER] 워커 ${worker.process.pid} 종료 → 재시작`);
    cluster.fork();
  });
} else {
  require('./server.js');  // ✅ 기존의 전체 서버 진입점
}
