import SwiftUI
import WidgetKit

@main
struct NTDWidgetsBundle: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        FocusWidget()
        FocusLiveActivity()
        LiveTaskActivity()
    }
}
