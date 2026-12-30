/**
 * 发布内容页面
 */
App.register('post-editor', (container) => {
  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-title">✍️ 发布内容</div>
        <div class="page-subtitle">发布官方图文/公告内容</div>
      </div>
    </div>

    <div class="card" style="max-width:800px;">
      <div class="card-body">
        <div class="form-group">
          <label class="form-label">内容类型</label>
          <div class="filter-tabs" id="type-tabs">
            <button class="filter-tab active" data-type="article">图文</button>
            <button class="filter-tab" data-type="video">视频</button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">标题 *</label>
          <input class="form-input" id="post-title" type="text" placeholder="请输入内容标题" />
        </div>

        <div class="form-group">
          <label class="form-label">正文内容</label>
          <textarea class="form-textarea" id="post-content" placeholder="请输入正文内容..." style="min-height:200px;"></textarea>
        </div>

        <div class="form-group">
          <label class="form-label">图片链接 (每行一个URL)</label>
          <textarea class="form-textarea" id="post-images" placeholder="https://example.com/image1.jpg&#10;https://example.com/image2.jpg" style="min-height:80px;"></textarea>
        </div>

        <div class="form-group">
          <label class="form-label">标签 (用逗号分隔)</label>
          <input class="form-input" id="post-tags" placeholder="旅行, 攻略, 推荐" />
        </div>

        <div style="margin-top:24px;">
          <button class="btn btn-primary" id="publish-btn">📤 发布内容</button>
        </div>
      </div>
    </div>
  `;

  let contentType = 'article';

  // 类型切换
  document.querySelectorAll('#type-tabs .filter-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('#type-tabs .filter-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      contentType = tab.dataset.type;
    });
  });

  // 发布按钮
  document.getElementById('publish-btn').addEventListener('click', async () => {
    const title = document.getElementById('post-title').value.trim();
    const content = document.getElementById('post-content').value.trim();
    const imagesText = document.getElementById('post-images').value.trim();
    const tagsText = document.getElementById('post-tags').value.trim();

    if (!title) {
      Toast.warning('请输入标题');
      return;
    }

    const images = imagesText.split('\n').filter(url => url.trim());
    const tags = tagsText.split(',').map(t => t.trim()).filter(t => t);

    const publishBtn = document.getElementById('publish-btn');
    publishBtn.disabled = true;
    publishBtn.textContent = '发布中...';

    try {
      const res = await API.post(API.endpoints.adminPublishContent, {
        title,
        content,
        type: contentType,
        images: JSON.stringify(images),
        tags: JSON.stringify(tags)
      });

      if (res.status === 'ok') {
        Toast.success('发布成功');
        // 清空表单
        document.getElementById('post-title').value = '';
        document.getElementById('post-content').value = '';
        document.getElementById('post-images').value = '';
        document.getElementById('post-tags').value = '';

        // 3秒后可跳转到内容管理
        setTimeout(() => {
          if (confirm('内容已发布成功！是否前往内容管理页面查看？')) {
            App.navigate('contents');
          }
        }, 500);
      } else {
        Toast.error(res.message || '发布失败');
      }
    } catch (error) {
      Toast.error(error.message || '发布失败');
    } finally {
      publishBtn.disabled = false;
      publishBtn.textContent = '📤 发布内容';
    }
  });
});