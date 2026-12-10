export default [
  { 
    path: '/home', 
    component: () => import('@/views/home/index.vue'),
    meta: {
      title: '首页'
    }
  },
  {
    path: '/num-chose',
    component: () => import('@/views/num-chose/index.vue'),
    meta: {
      title: '选号助手'
    }
  },
  {
    path: '/filter-center',
    component: () => import('@/views/filter-center/index.vue'),
    meta: {
      title: '筛选中心'
    }
  },
  {
    path: '/zodiac-filter',
    redirect: '/filter-center?tab=zodiac'
  },
  {
    path: '/head-tail-filter',
    redirect: '/filter-center?tab=head-tail'
  },
  {
    path: '/filter-numbers',
    component: () => import('@/views/filter-numbers/index.vue'),
    meta: {
      title: '筛选结果'
    }
  },
  {
    path: '/',
    redirect: '/home'
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/home'
  },
]