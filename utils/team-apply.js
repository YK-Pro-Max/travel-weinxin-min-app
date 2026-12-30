// utils/team-apply.js
// 组队申请提交器：搭子页面（match/match-detail/team-detail/same-uni-team）
// 统一通过后端 /messages/team-apply 提交申请，
// 后端同步写库（申请人"发出"记录立即出现在我的消息），
// 对方为真实用户时写入其收件箱并 WebSocket 实时推送

const apiConfig = require('../config/api.js');
const { post } = require('./request.js');

/**
 * 提交组队申请
 * @param {object} options
 * @param {object} options.match       - 搭子/队伍对象（name/creator/destination/time 等）
 * @param {number} [options.peerId]    - 对方真实用户 id（有则传）
 * @param {number} [options.teamId]    - 关联队伍 id（有则传）
 * @param {string} options.type        - 'join'=申请加入队伍 | 'invite'=邀请对方组队
 * @returns {Promise<{ok: boolean, deliveredToPeer: boolean}>}
 */
function submitTeamApply(options = {}) {
  const { match, peerId, teamId, type = 'join' } = options;
  const app = getApp();
  const userInfo = app.globalData.userInfo || wx.getStorageSync('userInfo') || {};

  const destination = match.destination || '';
  const travelTime = match.time || match.startTime || '';
  const peerName = match.name || match.creator || '';

  const content = type === 'invite'
    ? `邀请你一起去${destination}之旅`
    : `申请加入你的${destination}之旅`;

  return post(
    apiConfig.api.msgCenter.teamApply,
    {
      peerId: peerId != null ? Number(peerId) : undefined,
      peerName,
      peerAvatar: match.avatar || match.creatorAvatar || '',
      teamId: teamId != null ? Number(teamId) : undefined,
      destination,
      travelTime,
      content,
      applyInfo: {
        fromPage: 'match',
        applicantNickname: userInfo.nickname || userInfo.name || ''
      }
    },
    { showError: false }
  ).then(res => {
    const body = res.data || {};
    if (body.status === 'ok') {
      // 立即刷新全局未读角标，保证"我的消息"3秒内同步可见
      try {
        const notify = require('./notify.js');
        notify.refreshUnread();
      } catch (e) { /* ignore */ }
      return { ok: true, deliveredToPeer: !!(body.data && body.data.deliveredToPeer) };
    }
    return { ok: false, message: body.message || '发送失败' };
  }).catch(err => {
    console.error('提交组队申请失败:', err);
    return { ok: false, message: (err && err.message) || '网络异常，请稍后重试' };
  });
}

module.exports = { submitTeamApply };
