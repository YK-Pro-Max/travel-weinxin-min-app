/**
 * 访山河 · PC管理后台 - API 配置与请求工具
 */
const API = (function() {
  const BASE_URLS = [
    'http://localhost:3000/api',
    'http://127.0.0.1:3000/api'
  ];

  let currentBaseUrlIndex = 0;
  let currentBaseUrl = BASE_URLS[0];

  const endpoints = {
    adminLogin: '/admin/login',
    adminDashboard: '/admin/dashboard',
    adminUsers: '/admin/users',
    adminUserStatus: function(id) { return '/admin/users/' + id + '/status'; },
    adminUserDetail: function(id) { return '/admin/users/' + id; },
    adminUserProfile: function(id) { return '/admin/users/' + id + '/profile'; },
    adminUserPassword: function(id) { return '/admin/users/' + id + '/password'; },
    adminUserPoints: function(id) { return '/admin/users/' + id + '/points'; },
    adminUserUnlock: function(id) { return '/admin/users/' + id + '/unlock'; },
    adminContents: '/admin/contents',
    adminContentStatus: function(id) { return '/admin/contents/' + id + '/status'; },
    adminContentsBatchDelete: '/admin/contents/batch-delete',
    adminPublishContent: '/admin/contents/publish',
    adminOrders: '/admin/orders',
    adminOrderStatus: function(id) { return '/admin/orders/' + id + '/status'; },
    adminMallProducts: '/admin/mall/products',
    adminMallProduct: function(id) { return '/admin/mall/products/' + id; },
    adminMallProductStatus: function(id) { return '/admin/mall/products/' + id + '/status'; },
    adminCharityTasks: '/charity/admin/list',
    adminCharityTasksCreate: '/charity/admin/create',
    adminCharityTasksUpdate: function(id) { return '/charity/admin/update/' + id; },
    adminCharityTasksDelete: function(id) { return '/charity/admin/delete/' + id; },
    adminCharityTasksSubmissions: '/charity/admin/submissions',
    adminCharityTasksReview: function(id) { return '/charity/admin/review/' + id; },
    adminCharityTasksStats: '/charity/admin/stats',
    adminCharityTasksPendingCount: '/charity/admin/pending-count'
  };

  function getToken() {
    return localStorage.getItem('adminToken');
  }

  function getAuthHeaders() {
    var token = getToken();
    return token ? { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' };
  }

  function buildUrl(endpoint) {
    if (endpoint.indexOf('http') === 0) return endpoint;
    return currentBaseUrl + (endpoint.indexOf('/') === 0 ? endpoint : '/' + endpoint);
  }

  function tryFallback(callback) {
    var success = false;
    var tried = 0;
    
    function tryNext(index) {
      if (index >= BASE_URLS.length) {
        callback(false);
        return;
      }
      if (index === currentBaseUrlIndex) {
        tryNext(index + 1);
        return;
      }
      
      fetch(BASE_URLS[index] + '/test-db', { method: 'GET' })
        .then(function(resp) {
          if (resp.ok) {
            currentBaseUrlIndex = index;
            currentBaseUrl = BASE_URLS[index];
            console.log('[API] 切换到备用地址:', currentBaseUrl);
            callback(true);
          } else {
            tryNext(index + 1);
          }
        })
        .catch(function() {
          tryNext(index + 1);
        });
    }
    
    tryNext(0);
  }

  function request(method, endpoint, data, options) {
    data = data || null;
    options = options || {};
    
    var url = buildUrl(endpoint);
    var headers = {};
    var authHeaders = getAuthHeaders();
    for (var key in authHeaders) {
      headers[key] = authHeaders[key];
    }
    for (var optKey in options.headers) {
      headers[optKey] = options.headers[optKey];
    }

    var config = {
      method: method,
      headers: headers
    };
    for (var cfgKey in options) {
      if (cfgKey !== 'headers') {
        config[cfgKey] = options[cfgKey];
      }
    }

    if (data && method !== 'GET') {
      config.body = JSON.stringify(data);
    }

    return new Promise(function(resolve, reject) {
      fetch(url, config)
        .then(function(resp) {
          if (resp.status === 401) {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('adminInfo');
            window.location.hash = '#/login';
            reject(new Error('登录已过期，请重新登录'));
            return;
          }
          return resp.json();
        })
        .then(function(json) {
          resolve(json);
        })
        .catch(function(error) {
          if (error.message && error.message.indexOf('登录已过期') !== -1) {
            reject(error);
            return;
          }

          console.warn('[API] 请求失败，尝试备用地址...', error.message);
          tryFallback(function(switched) {
            if (switched) {
              request(method, endpoint, data, options).then(resolve).catch(reject);
            } else {
              reject(new Error(error.message || '网络请求失败，请检查后端服务是否启动'));
            }
          });
        });
    });
  }

  return {
    endpoints: endpoints,

    get: function(endpoint, params, options) {
      params = params || {};
      options = options || {};
      
      var url = endpoint;
      var qsParts = [];
      for (var key in params) {
        var val = params[key];
        if (val !== '' && val !== null && val !== undefined) {
          qsParts.push(encodeURIComponent(key) + '=' + encodeURIComponent(val));
        }
      }
      if (qsParts.length > 0) {
        url += (endpoint.indexOf('?') !== -1 ? '&' : '?') + qsParts.join('&');
      }
      return request('GET', url, null, options);
    },

    post: function(endpoint, data, options) {
      data = data || {};
      options = options || {};
      return request('POST', endpoint, data, options);
    },

    put: function(endpoint, data, options) {
      data = data || {};
      options = options || {};
      return request('PUT', endpoint, data, options);
    },

    delete: function(endpoint, options) {
      options = options || {};
      return request('DELETE', endpoint, null, options);
    },

    getToken: getToken,

    checkConnection: function(callback) {
      fetch(currentBaseUrl + '/test-db')
        .then(function(resp) {
          callback(resp.ok);
        })
        .catch(function() {
          tryFallback(callback);
        });
    },

    getBaseURL: function() {
      return currentBaseUrl;
    }
  };
})();