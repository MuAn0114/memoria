// src/socket.js



const { getName } = require('./DB');
const jwt = require('jsonwebtoken');
// const { ieNoOpen } = require('helmet'); TODO : 보안용 라이브러리 추후 적용하기. 

// ========================================
//#region 토큰 인증용 헬퍼 함수
// ========================================

function extractTokenFromCookie(cookieStr) {
    const cookies = cookieStr.split(';');
    const providers = ['local', 'google', 'kakao', 'naver'];
    for (const provider of providers) {
        const key = `accessToken_${provider}`;
        for (const cookie of cookies) {
            const [k, v] = cookie.trim().split('=');
            if (k === key) return v;
        }
    }
    return null;
}


function socketAuth(socket, next) {
    let token = socket.handshake.auth?.token ||
        (socket.handshake.headers['authorization']?.split(' ')[1]) ||
        (socket.handshake.headers.cookie ? extractTokenFromCookie(socket.handshake.headers.cookie) : null);

    if (!token) {
        console.log(`인증 토큰 없음 - Socket: ${socket.id}`);
        return next(new Error('인증 토큰이 없습니다.'));
    }

    try {
        socket.user = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
        console.log(`인증 성공 - User: ${socket.user.subject_id}, Socket: ${socket.id}`);
        next();
    } catch (err) {
        console.log(`토큰 검증 실패 - Socket: ${socket.id}, Error: ${err.message}`);
        next(new Error('유효하지 않은 토큰'));
    }
}

// ========================================
//#endregion
// ========================================
// #region  그룹 내 참가자 관리용 헬퍼 함수 
const groupMembers = new Map();

const addMember = (group_id, subject_id, name) => {
    if (!groupMembers.has(group_id)) groupMembers.set(group_id, new Map());
    groupMembers.get(group_id).set(subject_id, name);
}

const removeMember = (groupId, subjectId) => {
    const m = groupMembers.get(groupId);
    if (!m) return;
    m.delete(subjectId);
    if (m.size === 0) groupMembers.delete(groupId); // 아무도 없으면 맵 자체 제거
};

// 특정 그룹의 사용자 명단 뽑기
const getMemberList = (groupId) => {
    const m = groupMembers.get(groupId);
    if (!m) return [];
    return [...m.entries()].map(([subjectId, name]) => ({ subjectId, name }));
};

// 특정 사용자가 속한 그룹 찾기
const findUserGroup = (subjectId) => {
    for (const [groupId, members] of groupMembers.entries()) {
        if (members.has(subjectId)) {
            return groupId;
        }
    }
    return null;
};

// 사용자를 현재 속한 그룹에서 제거
const removeUserFromCurrentGroup = (subjectId) => {
    const currentGroup = findUserGroup(subjectId);
    if (currentGroup) {
        removeMember(currentGroup, subjectId);
        return currentGroup;
    }
    return null;
};


// function getJoinedGroup(socket) {
//     // socket.rooms에는 항상 자신의 socket.id가 포함돼 있으므로 제외
//     return [...socket.rooms].filter(r => r !== socket.id);
// }

// ========================================
// #endregion
// ========================================


module.exports = function (io) {

    //소켓 인증
    io.use(socketAuth);

    io.on('connection', async (socket) => {
        // ShareDB 스트림 생성

        const subject_id = socket.user.subject_id;
        const user = await getName(subject_id);
        const name = user?.name || '무명객';

        console.log(` ${name}님이 소켓에 연결되었습니다 `);

        // 그룹 입장 처리
        socket.on('join_group', async (group_id) => {
            console.log('join_group 요청 감지됨:', group_id);

            const newRoom = group_id.toString();

            try {

                // 사용자 정보 조회
                const subject_id = socket.user.subject_id;
                const user = await getName(subject_id);
                const name = user?.name || '무명객';

                // 기존 그룹에서 먼저 제거 (더 간단한 방식)
                const oldGroup = removeUserFromCurrentGroup(subject_id);
                if (oldGroup && oldGroup !== newRoom) {
                    await socket.leave(oldGroup);
                    io.to(oldGroup).emit('user_left', {
                        userId: subject_id,
                        groupMemberList: getMemberList(oldGroup)
                    });
                }

                const span = Date.now();
                console.log(`join_group → groupId: ${newRoom}`);



                // 새 그룹 참여
                await socket.join(newRoom);
                addMember(newRoom, subject_id, name);

                io.to(newRoom).emit('join_group_ack', {
                    userId: subject_id,
                    userName: name,
                    groupMemberList: getMemberList(newRoom)
                });

                console.log(`🎉 join_group 완료 ${Date.now() - span}ms. ${name}님이 ${newRoom}에 참가했습니다.`);


            } catch (err) {
                console.error('❌ join_group 실패', err);
                socket.emit('join_group_err', `그룹 참여 실패: ${err.message}`
                );
            }
        });

        // 그룹 퇴장 처리
        socket.on('leave_group', async () => { // group_id 매개변수 제거
            try {

                // 사용자 정보 조회
                const subject_id = socket.user.subject_id;
                const user = await getName(subject_id);
                const name = user.name;
                // 서버가 사용자의 현재 그룹을 찾아서 처리
                const currentGroup = removeUserFromCurrentGroup(subject_id);

                if (currentGroup) {
                    await socket.leave(currentGroup);
                    io.to(currentGroup).emit('leave_group_ack', {
                        userId: subject_id,
                        userName: name,
                        groupMemberList: getMemberList(currentGroup)
                    });


                    console.log(`${name}님이 ${currentGroup}번 그룹을 나갔습니다.`);
                } else {
                    // 어떤 그룹에도 속하지 않은 경우
                    console.log(`${name}님은 어떤 그룹에도 속해있지 않습니다`);
                    socket.emit('leave_group_err', `현재 ${name}님이 참여 중인 그룹이 없습니다.`);
                }
            } catch (err) {
                console.error('❌ leave_group 실패', err);
                socket.emit('leave_group_err', {
                    message: `그룹 탈퇴 실패: ${err.message}`
                });
            }
        });

        socket.on('disconnect', async (reason) => {

            //사용자 정보 조회
            const subject_id = socket.user.subject_id;
            const user = await getName(subject_id);
            const name = user.name;


            // 일관된 방식으로 처리
            const currentGroup = removeUserFromCurrentGroup(subject_id);

            if (currentGroup) {
                io.to(currentGroup).emit('leave_group_ack', {
                    userId: subject_id,
                    groupMemberList: getMemberList(currentGroup)
                });
                console.log(`${name}님이 소켓 연결 해제로 ${currentGroup}번 그룹을 나갔습니다.`);
            }

            console.log(`${name}님이 소켓 연결 해제되었습니다: ${socket.id}, 사유: ${reason}`);
        });



    });


    // 빈 그룹 정리 (주기적 실행)
    setInterval(() => {
        for (const [groupId, members] of groupMembers.entries()) {
            if (members.size === 0) {
                groupMembers.delete(groupId);
                console.log(`빈 그룹 정리: ${groupId}`);
            }
        }
    }, 300000); // 5분마다 정리
};


